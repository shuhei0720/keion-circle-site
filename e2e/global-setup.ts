import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import path from 'path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

/** E2E で使う固定ユーザー。ログインは e2e/helpers.ts の関数を使う */
export const E2E_PASSWORD = 'password123'
export const E2E_USERS = [
  { email: 'admin@example.com', name: 'サイト管理者テスト', role: 'site_admin', verified: true },
  { email: 'admin-role@example.com', name: '管理者テスト', role: 'admin', verified: true },
  { email: 'test@example.com', name: 'メンバーテスト', role: 'member', verified: true },
  { email: 'member2@example.com', name: 'メンバーテスト2', role: 'member', verified: true },
  { email: 'unverified@example.com', name: '未確認テスト', role: 'member', verified: false },
] as const

/**
 * E2E テストの準備。固定パスワードのユーザーを作るため、接続先がローカルでなければ止める。
 */
async function globalSetup() {
  assertLocalDatabase(process.env.DATABASE_URL)

  const prisma = new PrismaClient()
  try {
    const password = await bcrypt.hash(E2E_PASSWORD, 10)
    for (const user of E2E_USERS) {
      const data = {
        name: user.name,
        role: user.role,
        password,
        emailVerified: user.verified ? new Date() : null,
        emailNotifications: false,
      }
      await prisma.user.upsert({ where: { email: user.email }, update: data, create: { email: user.email, ...data } })
    }
  } finally {
    await prisma.$disconnect()
  }
}

export default globalSetup
