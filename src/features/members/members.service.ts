// メンバーに関するユースケース。
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { assertSiteAdmin } from '@/lib/authorize'
import { isRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import {
  deleteUser,
  findActiveMembers,
  findAllUsersForAdmin,
  findMemberProfile,
  findMemberProfiles,
  findNotificationRecipients,
  findOwnProfile,
  findUserRole,
  updateAvatarUrl,
  updateOwnProfile,
  updateUserNotifications,
  updateUserRole,
} from './members.repository'
import { INSTRUMENT_CHOICES, type MemberAdminRow, type MemberProfile, type PersonRef } from './members.types'

/** 出欠表・参加者の選択に使うメンバーの一覧 */
export function listActiveMembers(): Promise<PersonRef[]> {
  return findActiveMembers()
}

export function listMemberProfiles(): Promise<MemberProfile[]> {
  return findMemberProfiles()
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

/** お知らせメールの宛先。操作した本人は除く */
export function listNotificationRecipients(excludeUserId?: string) {
  return findNotificationRecipients(excludeUserId)
}

export async function listUsersForAdmin(actor: Actor): Promise<MemberAdminRow[]> {
  assertSiteAdmin(actor)
  return findAllUsersForAdmin()
}

export async function changeRole(actor: Actor, userId: string, role: unknown): Promise<void> {
  assertSiteAdmin(actor)
  if (!isRole(role)) throw new ValidationError('役割が正しくありません')
  if (userId === actor.id) throw new ForbiddenError('自分の役割は変更できません')
  if ((await findUserRole(userId)) === null) throw new NotFoundError('メンバーが見つかりませんでした')
  await updateUserRole(userId, role)
}

export async function changeNotifications(actor: Actor, userId: string, enabled: boolean): Promise<void> {
  assertSiteAdmin(actor)
  if ((await findUserRole(userId)) === null) throw new NotFoundError('メンバーが見つかりませんでした')
  await updateUserNotifications(userId, enabled)
}

export async function removeUser(actor: Actor, userId: string): Promise<void> {
  assertSiteAdmin(actor)
  if (userId === actor.id) throw new ForbiddenError('自分自身は削除できません')
  if ((await findUserRole(userId)) === null) throw new NotFoundError('メンバーが見つかりませんでした')
  await deleteUser(userId)
}

export async function saveOwnProfile(actor: Actor, raw: { name: unknown; bio: unknown; instruments: unknown; emailNotifications: unknown }): Promise<void> {
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name) throw new ValidationError('名前を入力してください')
  if (name.length > 40) throw new ValidationError('名前は40文字以内で入力してください')
  const bio = typeof raw.bio === 'string' ? raw.bio.trim() : ''
  if (bio.length > 1000) throw new ValidationError('自己紹介は1000文字以内で入力してください')
  const allowed = new Set<string>(INSTRUMENT_CHOICES)
  const instruments = (Array.isArray(raw.instruments) ? raw.instruments : []).filter((v): v is string => typeof v === 'string' && allowed.has(v))
  await updateOwnProfile(actor.id, { name, bio: bio || null, instruments: [...new Set(instruments)], emailNotifications: raw.emailNotifications === true })
}

export async function saveOwnAvatar(actor: Actor, avatarUrl: string | null): Promise<void> {
  await updateAvatarUrl(actor.id, avatarUrl)
}
