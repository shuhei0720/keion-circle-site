// 登録・ログインまわりのデータベースの読み書き。
import { prisma } from '@/lib/prisma'
import { findUserIdByEmail } from '@/lib/user-email'

/** メールアドレスから利用者を探す（大文字・小文字の違いは同じ人として扱う） */
export async function findUserForAuth(email: string): Promise<{ id: string; email: string; emailVerified: Date | null } | null> {
  const id = await findUserIdByEmail(email)
  if (!id) return null
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, emailVerified: true } })
  return user?.email ? { id: user.id, email: user.email, emailVerified: user.emailVerified } : null
}

/** 利用者のメールアドレス。いなければ null */
export async function findUserEmail(id: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id }, select: { email: true } })
  return user?.email ?? null
}

/** 登録の途中の利用者を作る。パスワードは、メールのリンクを開いたあとで決めるので、まだ持たない */
export async function createPendingUser(data: { name: string; email: string }): Promise<string> {
  const user = await prisma.user.create({
    data: { name: data.name, email: data.email, password: null, role: 'member', emailVerified: null, emailNotifications: true },
    select: { id: true },
  })
  return user.id
}

/**
 * 登録の途中の人が、登録し直したときに名前を入れ替える。
 * 以前の方式で保存されていたパスワードは捨てる（だれが決めたものか分からないため）。
 */
export async function renamePendingUser(id: string, name: string): Promise<void> {
  await prisma.user.updateMany({ where: { id, emailVerified: null }, data: { name, password: null } })
}

export async function findTokenExpiry(identifier: string): Promise<Date | null> {
  const token = await prisma.verificationToken.findFirst({ where: { identifier }, orderBy: { expires: 'desc' }, select: { expires: true } })
  return token?.expires ?? null
}

/** 同じ宛先の古いトークンを消して、新しいトークンを保存する */
export async function replaceToken(identifier: string, tokenHash: string, expires: Date): Promise<void> {
  await prisma.$transaction([
    prisma.verificationToken.deleteMany({ where: { identifier } }),
    prisma.verificationToken.create({ data: { identifier, token: tokenHash, expires } }),
  ])
}

export async function findToken(tokenHash: string) {
  return prisma.verificationToken.findUnique({ where: { token: tokenHash }, select: { identifier: true, expires: true } })
}

export async function deleteToken(tokenHash: string): Promise<void> {
  await prisma.verificationToken.deleteMany({ where: { token: tokenHash } })
}

export async function deleteTokensFor(identifier: string): Promise<void> {
  await prisma.verificationToken.deleteMany({ where: { identifier } })
}

/**
 * パスワードを決める（登録の完了・再設定の両方）。
 * メールのリンクを開けた＝メールアドレスの持ち主なので、未確認なら確認済みにする。
 * 変えた日時を残し、それより前のログインを無効にする。通知を受け取る端末も外す（ログインできなくなった端末に届かないように）。
 * @returns 利用者のメールアドレス。利用者がいなければ null
 */
export async function setPassword(userId: string, passwordHash: string, now: Date): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerified: true } })
  if (!user?.email) return null
  await prisma.user.update({ where: { id: userId }, data: { password: passwordHash, emailVerified: user.emailVerified ?? now, passwordChangedAt: now, pushDevices: { deleteMany: {} } } })
  return user.email
}
