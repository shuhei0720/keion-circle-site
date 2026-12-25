// 登録・ログインまわりのデータベースの読み書き。
import { prisma } from '@/lib/prisma'

export async function findUserForAuth(email: string) {
  return prisma.user.findUnique({ where: { email }, select: { id: true, password: true, emailVerified: true } })
}

export async function createUser(data: { name: string; email: string; passwordHash: string }): Promise<string> {
  const user = await prisma.user.create({
    data: { name: data.name, email: data.email, password: data.passwordHash, role: 'member', emailVerified: null, emailNotifications: true },
    select: { id: true },
  })
  return user.id
}

/** まだメール確認が済んでいない人の、名前とパスワードを登録し直す */
export async function replaceUnverifiedUser(id: string, data: { name: string; passwordHash: string }): Promise<void> {
  await prisma.user.updateMany({ where: { id, emailVerified: null }, data: { name: data.name, password: data.passwordHash } })
}

export async function findTokenExpiry(identifier: string): Promise<Date | null> {
  const token = await prisma.verificationToken.findFirst({ where: { identifier }, orderBy: { expires: 'desc' }, select: { expires: true } })
  return token?.expires ?? null
}

/** 同じ宛先の古いトークンを消して、新しいトークンを保存する */
export async function replaceToken(identifier: string, token: string, expires: Date): Promise<void> {
  await prisma.$transaction([
    prisma.verificationToken.deleteMany({ where: { identifier } }),
    prisma.verificationToken.create({ data: { identifier, token, expires } }),
  ])
}

export async function findToken(token: string) {
  return prisma.verificationToken.findUnique({ where: { token }, select: { identifier: true, expires: true } })
}

export async function deleteToken(token: string): Promise<void> {
  await prisma.verificationToken.deleteMany({ where: { token } })
}

export async function markEmailVerified(email: string, now: Date): Promise<boolean> {
  const result = await prisma.user.updateMany({ where: { email }, data: { emailVerified: now } })
  return result.count > 0
}

/** パスワードを更新する。再設定のメールを受け取れた＝メールアドレスの持ち主なので、未確認なら確認済みにする */
export async function updatePassword(email: string, passwordHash: string, now: Date): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } })
  if (!user) return false
  await prisma.user.update({ where: { id: user.id }, data: { password: passwordHash, emailVerified: user.emailVerified ?? now } })
  return true
}
