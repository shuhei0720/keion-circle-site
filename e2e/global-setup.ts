import { createHash } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import path from 'path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'
import { E2E_LINK_TOKENS, E2E_PASSWORD, E2E_USERS } from './users'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

/**
 * E2E テストの準備。固定パスワードのユーザーを作るため、接続先がローカルでなければ止める。
 */
async function globalSetup() {
  assertLocalDatabase(process.env.DATABASE_URL)

  const prisma = new PrismaClient()
  try {
    const password = await bcrypt.hash(E2E_PASSWORD, 10)
    for (const user of Object.values(E2E_USERS)) {
      const data = {
        name: user.name,
        role: user.role,
        // 登録の途中の人は、まだパスワードを持たない
        password: user.verified ? password : null,
        passwordChangedAt: null,
        emailVerified: user.verified ? new Date() : null,
        emailNotifications: false,
        // プロフィールの編集を試す人は、毎回まっさらな状態から始める
        ...(user.email === E2E_USERS.profile.email ? { bio: null, instruments: null } : {}),
      }
      await prisma.user.upsert({ where: { email: user.email }, update: data, create: { email: user.email, ...data } })
    }

    // メールのリンクが使える状態を作る（アプリと同じく、値の SHA-256 を保存する）
    const links = [
      { kind: 'verify', email: E2E_USERS.pending.email, token: E2E_LINK_TOKENS.verify },
      { kind: 'reset', email: E2E_USERS.resetTarget.email, token: E2E_LINK_TOKENS.reset },
    ]
    for (const link of links) {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: link.email }, select: { id: true } })
      const identifier = `${link.kind}:${user.id}`
      await prisma.verificationToken.deleteMany({ where: { identifier } })
      await prisma.verificationToken.create({
        data: { identifier, token: createHash('sha256').update(link.token).digest('hex'), expires: new Date(Date.now() + 60 * 60 * 1000) },
      })
    }
  } finally {
    await prisma.$disconnect()
  }
}

export default globalSetup
