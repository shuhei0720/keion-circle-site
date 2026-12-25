import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import path from 'path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'
import { E2E_PASSWORD, E2E_USERS } from './users'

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
        password,
        emailVerified: user.verified ? new Date() : null,
        emailNotifications: false,
        // プロフィールの編集を試す人は、毎回まっさらな状態から始める
        ...(user.email === E2E_USERS.profile.email ? { bio: null, instruments: null } : {}),
      }
      await prisma.user.upsert({ where: { email: user.email }, update: data, create: { email: user.email, ...data } })
    }
  } finally {
    await prisma.$disconnect()
  }
}

export default globalSetup
