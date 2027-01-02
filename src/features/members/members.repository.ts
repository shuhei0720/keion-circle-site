// メンバー（User）のデータベース読み書き。パスワードのハッシュ値は、ここから外へ出さない。
import type { Prisma } from '@prisma/client'
import type { Recipient } from '@/lib/notifications'
import { prisma } from '@/lib/prisma'
import type { ProfileInput } from './members.logic'
import { PERSON_SELECT, parseInstruments, type MemberAdminRow, type MemberProfile, type PersonRef } from './members.types'

const PROFILE_SELECT = { ...PERSON_SELECT, bio: true, instruments: true, role: true, createdAt: true } as const

/** ログインできる状態のメンバー（メール確認済み）の一覧。出欠表や参加者の選択に使う */
export async function findActiveMembers(): Promise<PersonRef[]> {
  return prisma.user.findMany({
    where: { emailVerified: { not: null } },
    select: PERSON_SELECT,
    orderBy: [{ name: 'asc' }, { createdAt: 'asc' }],
  })
}

export async function findMemberProfiles(): Promise<MemberProfile[]> {
  const rows = await prisma.user.findMany({
    where: { emailVerified: { not: null } },
    select: PROFILE_SELECT,
    orderBy: [{ createdAt: 'asc' }],
  })
  return rows.map((row) => ({ ...row, instruments: parseInstruments(row.instruments) }))
}

export async function findMemberProfile(id: string): Promise<MemberProfile | null> {
  const row = await prisma.user.findUnique({ where: { id }, select: PROFILE_SELECT })
  return row ? { ...row, instruments: parseInstruments(row.instruments) } : null
}

/** 自分のプロフィール編集に使う情報（メールアドレスと通知設定を含む） */
export async function findOwnProfile(id: string) {
  const row = await prisma.user.findUnique({
    where: { id },
    select: { ...PROFILE_SELECT, email: true, emailNotifications: true },
  })
  return row ? { ...row, instruments: parseInstruments(row.instruments) } : null
}

/** 管理画面用の全ユーザー（未確認のユーザーも含む） */
export async function findAllUsersForAdmin(): Promise<MemberAdminRow[]> {
  const rows = await prisma.user.findMany({
    select: { ...PROFILE_SELECT, email: true, emailNotifications: true, emailVerified: true, password: true, _count: { select: { posts: true } } },
    orderBy: { createdAt: 'desc' },
  })
  return rows.map(({ password, emailVerified, instruments, _count, ...rest }) => ({
    ...rest,
    postCount: _count.posts,
    instruments: parseInstruments(instruments),
    emailVerified: emailVerified !== null,
    hasPassword: password !== null,
  }))
}

export async function findUserRole(id: string): Promise<string | null> {
  const row = await prisma.user.findUnique({ where: { id }, select: { role: true } })
  return row?.role ?? null
}

/** 渡した ID のうち、いまも登録されている利用者の ID を返す */
export async function findExistingUserIds(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } })
  return rows.map((row) => row.id)
}

/** サイト管理者が1人もいなくなる変更を、取り消すための印 */
class NoSiteAdminLeft extends Error {}

/**
 * サイト管理者の行を押さえてから変更し、変更後にサイト管理者が1人も残らないなら取り消す。
 * 2人のサイト管理者が、同時にお互いを降格・削除しても、最後の1人は残る。
 * @returns 変更できたら結果、サイト管理者がいなくなるので取り消したら null
 */
async function keepingSiteAdmin<T>(change: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | null> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "role" = 'site_admin' FOR UPDATE`
      const result = await change(tx)
      if ((await tx.user.count({ where: { role: 'site_admin' } })) === 0) throw new NoSiteAdminLeft()
      return result
    })
  } catch (err) {
    if (err instanceof NoSiteAdminLeft) return null
    throw err
  }
}

/** @returns サイト管理者が1人もいなくなるため変更しなかったら false */
export async function updateUserRole(id: string, role: string): Promise<boolean> {
  return (await keepingSiteAdmin((tx) => tx.user.update({ where: { id }, data: { role }, select: { id: true } }))) !== null
}

export async function updateUserNotifications(id: string, emailNotifications: boolean): Promise<void> {
  await prisma.user.update({ where: { id }, data: { emailNotifications } })
}

/**
 * ユーザーを削除する。
 * 活動報告は「書いた人が消えると一緒に消える」設定になっているので、先に引き継ぎ先へ付け替えて残す。
 * @returns 引き継いだ活動報告の件数。サイト管理者が1人もいなくなるため削除しなかったら null
 */
export async function deleteUserKeepingPosts(id: string, newOwnerId: string): Promise<number | null> {
  return keepingSiteAdmin(async (tx) => {
    const moved = await tx.post.updateMany({ where: { userId: id }, data: { userId: newOwnerId } })
    await tx.user.delete({ where: { id } })
    return moved.count
  })
}

export async function findAvatarUrl(id: string): Promise<string | null> {
  const row = await prisma.user.findUnique({ where: { id }, select: { avatarUrl: true } })
  return row?.avatarUrl ?? null
}

/**
 * @param also 同じトランザクションで一緒に行う更新。前の名前を受け取る
 * @returns also の結果
 */
export function updateOwnProfile<T>(id: string, data: ProfileInput, also: (tx: Prisma.TransactionClient, previousName: string | null) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const { name: previousName } = await tx.user.findUniqueOrThrow({ where: { id }, select: { name: true } })
    await tx.user.update({
      where: { id },
      data: { name: data.name, bio: data.bio, instruments: JSON.stringify(data.instruments), emailNotifications: data.emailNotifications },
    })
    return also(tx, previousName)
  })
}

export async function updateAvatarUrl(id: string, avatarUrl: string | null): Promise<void> {
  await prisma.user.update({ where: { id }, data: { avatarUrl } })
}

/** お知らせの宛先。メールを受け取る人と、通知を入れた端末のある人。メールを止めている人の email は null にする */
async function findRecipients(where: Prisma.UserWhereInput): Promise<Recipient[]> {
  const mailable: Prisma.UserWhereInput = { emailNotifications: true, emailVerified: { not: null }, email: { not: null } }
  const rows = await prisma.user.findMany({
    where: { AND: [where, { OR: [mailable, { pushDevices: { some: {} } }] }] },
    select: { id: true, email: true, name: true, emailNotifications: true, emailVerified: true },
  })
  return rows.map(({ emailNotifications, emailVerified, email, ...row }) => ({ ...row, email: emailNotifications && emailVerified ? email : null }))
}

export const findNotificationRecipients = (excludeUserId?: string) => findRecipients(excludeUserId ? { id: { not: excludeUserId } } : {})

/** サイトの運用に関わる知らせ（バックアップの失敗など）の宛先 */
export const findSiteAdminRecipients = () => findRecipients({ role: 'site_admin' })
