// メンバーに関するユースケース。
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { assertSiteAdmin } from '@/lib/authorize'
import { isRole } from '@/lib/roles'
import { imagePublicBase } from '@/lib/storage-urls'
import type { Actor } from '@/lib/session'
import {
  deleteUserKeepingPosts,
  findActiveMembers,
  findAllUsersForAdmin,
  findAvatarUrl,
  findExistingUserIds,
  findMemberProfile,
  findMemberProfiles,
  findNotificationRecipients,
  findSiteAdminRecipients,
  findOwnProfile,
  findUserRole,
  updateAvatarUrl,
  updateOwnProfile,
  updateUserNotifications,
  updateUserRole,
} from './members.repository'
import { isOwnAvatarUrl, parseProfileInput, sortMembers } from './members.logic'
import type { MemberAdminRow, MemberProfile, PersonRef } from './members.types'

/** 出欠表・参加者の選択に使うメンバーの一覧 */
export function listActiveMembers(): Promise<PersonRef[]> {
  return findActiveMembers()
}

/** 名簿（管理者を先に、あとは登録の古い順） */
export async function listMemberProfiles(): Promise<MemberProfile[]> {
  return sortMembers(await findMemberProfiles())
}

export async function getMemberProfile(id: string): Promise<MemberProfile> {
  const profile = await findMemberProfile(id)
  if (!profile) throw new NotFoundError('メンバーが見つかりませんでした')
  return profile
}

export async function getOwnProfile(actor: Actor) {
  const profile = await findOwnProfile(actor.id)
  if (!profile) throw new NotFoundError()
  return profile
}

/** お知らせの宛先（メールを受け取る人と、通知を入れた人）。操作した本人は除く */
export function listNotificationRecipients(excludeUserId?: string) {
  return findNotificationRecipients(excludeUserId)
}

/** サイト管理者への、運用の知らせの宛先（サーバーの中だけで使う） */
export function listSiteAdminRecipients() {
  return findSiteAdminRecipients()
}

export async function listUsersForAdmin(actor: Actor): Promise<MemberAdminRow[]> {
  assertSiteAdmin(actor)
  return findAllUsersForAdmin()
}

const LAST_SITE_ADMIN = 'サイト管理者がいなくなるため変更できません。ページを読み込み直してください。'

/** 渡した ID のうち、いまも登録されている利用者の ID だけを、元の順で返す（退会した人の ID を保存しようとして失敗しないため） */
export async function keepExistingUserIds(ids: string[]): Promise<string[]> {
  const existing = new Set(await findExistingUserIds(ids))
  return ids.filter((id) => existing.has(id))
}

export async function changeRole(actor: Actor, userId: string, role: unknown): Promise<void> {
  assertSiteAdmin(actor)
  if (!isRole(role)) throw new ValidationError('役割が正しくありません')
  if (userId === actor.id) throw new ForbiddenError('自分の役割は変更できません')
  if ((await findUserRole(userId)) === null) throw new NotFoundError('メンバーが見つかりませんでした')
  if (!(await updateUserRole(userId, role))) throw new ValidationError(LAST_SITE_ADMIN)
}

export async function changeNotifications(actor: Actor, userId: string, enabled: boolean): Promise<void> {
  assertSiteAdmin(actor)
  if ((await findUserRole(userId)) === null) throw new NotFoundError('メンバーが見つかりませんでした')
  await updateUserNotifications(userId, enabled)
}

/**
 * ユーザーを削除する。その人が書いた活動報告は、操作したサイト管理者へ引き継いで残す。
 * @returns 引き継いだ活動報告の件数
 */
export async function removeUser(actor: Actor, userId: string): Promise<{ movedPosts: number; avatarUrl: string | null }> {
  assertSiteAdmin(actor)
  if (userId === actor.id) throw new ForbiddenError('自分自身は削除できません')
  if ((await findUserRole(userId)) === null) throw new NotFoundError('メンバーが見つかりませんでした')
  const avatarUrl = await findAvatarUrl(userId)
  const movedPosts = await deleteUserKeepingPosts(userId, actor.id)
  if (movedPosts === null) throw new ValidationError(LAST_SITE_ADMIN)
  return { movedPosts, avatarUrl }
}

export async function saveOwnProfile(actor: Actor, raw: Parameters<typeof parseProfileInput>[0]): Promise<void> {
  await updateOwnProfile(actor.id, parseProfileInput(raw))
}

/**
 * 自分のアイコンを登録する。本人がアップロードした画像だけを受け付ける。
 * @returns 置き換えられた前のアイコンの URL（保存先から消すのに使う）
 */
export async function saveOwnAvatar(actor: Actor, avatarUrl: unknown): Promise<{ previousUrl: string | null }> {
  const base = imagePublicBase()
  if (!isOwnAvatarUrl(avatarUrl, actor.id, base)) throw new ValidationError('アイコンの画像が正しくありません。選び直してください。')
  const previousUrl = await findAvatarUrl(actor.id)
  await updateAvatarUrl(actor.id, avatarUrl)
  return { previousUrl: previousUrl && previousUrl !== avatarUrl && isOwnAvatarUrl(previousUrl, actor.id, base) ? previousUrl : null }
}

/** 自分がアイコン用に送った写真のうち、いま使っていないものを選ぶ */
export async function unusedAvatars(actor: Actor, urls: unknown): Promise<string[]> {
  const current = await findAvatarUrl(actor.id)
  const base = imagePublicBase()
  return (Array.isArray(urls) ? urls : []).slice(0, 20).filter((url) => isOwnAvatarUrl(url, actor.id, base) && url !== current)
}

export async function removeOwnAvatar(actor: Actor): Promise<{ previousUrl: string | null }> {
  const previousUrl = await findAvatarUrl(actor.id)
  await updateAvatarUrl(actor.id, null)
  return { previousUrl: previousUrl && isOwnAvatarUrl(previousUrl, actor.id, imagePublicBase()) ? previousUrl : null }
}
