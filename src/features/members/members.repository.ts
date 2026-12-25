// メンバー（User）のデータベース読み書き。パスワードのハッシュ値は、ここから外へ出さない。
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

export async function updateUserRole(id: string, role: string): Promise<void> {
  await prisma.user.update({ where: { id }, data: { role } })
}

export async function updateUserNotifications(id: string, emailNotifications: boolean): Promise<void> {
  await prisma.user.update({ where: { id }, data: { emailNotifications } })
}

/**
 * ユーザーを削除する。
 * 活動報告は「書いた人が消えると一緒に消える」設定になっているので、先に引き継ぎ先へ付け替えて残す。
 * @returns 引き継いだ活動報告の件数
 */
export async function deleteUserKeepingPosts(id: string, newOwnerId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const moved = await tx.post.updateMany({ where: { userId: id }, data: { userId: newOwnerId } })
    await tx.user.delete({ where: { id } })
    return moved.count
  })
}

export async function findAvatarUrl(id: string): Promise<string | null> {
  const row = await prisma.user.findUnique({ where: { id }, select: { avatarUrl: true } })
  return row?.avatarUrl ?? null
}

export async function updateOwnProfile(id: string, data: ProfileInput): Promise<void> {
  await prisma.user.update({
    where: { id },
    data: { name: data.name, bio: data.bio, instruments: JSON.stringify(data.instruments), emailNotifications: data.emailNotifications },
  })
}

export async function updateAvatarUrl(id: string, avatarUrl: string | null): Promise<void> {
  await prisma.user.update({ where: { id }, data: { avatarUrl } })
}

/** お知らせメールの宛先（通知が ON で、メール確認済みの人） */
export async function findNotificationRecipients(excludeUserId?: string): Promise<{ email: string; name: string | null }[]> {
  const rows = await prisma.user.findMany({
    where: { emailNotifications: true, emailVerified: { not: null }, email: { not: null }, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
    select: { email: true, name: true },
  })
  return rows.filter((row): row is { email: string; name: string | null } => row.email !== null)
}
