import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import path from 'path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'
import { E2E_PREFIX, E2E_SIGNUP_DOMAIN } from './users'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

/**
 * E2E テストの後始末。テストが作ったデータ（題名が「E2E 」で始まるもの）だけを消す。
 * データを消すので、接続先がローカルでなければ止める。
 */
async function globalTeardown() {
  assertLocalDatabase(process.env.DATABASE_URL)

  const prisma = new PrismaClient()
  try {
    const title = { startsWith: E2E_PREFIX }
    await prisma.poll.deleteMany({ where: { title } })
    await prisma.post.deleteMany({ where: { title } })
    await prisma.activitySchedule.deleteMany({ where: { title } })
    await prisma.event.deleteMany({ where: { title } })
    // 使わずに残ったリンク（`種類:利用者のID`）も、利用者と一緒に消す
    const users = await prisma.user.findMany({ where: { email: { endsWith: E2E_SIGNUP_DOMAIN } }, select: { id: true } })
    await prisma.verificationToken.deleteMany({ where: { identifier: { in: users.flatMap(({ id }) => [`verify:${id}`, `reset:${id}`]) } } })
    await prisma.user.deleteMany({ where: { email: { endsWith: E2E_SIGNUP_DOMAIN } } })
  } finally {
    await prisma.$disconnect()
  }
}

export default globalTeardown
