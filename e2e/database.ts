// テストの準備と後始末のために、手元のデータベースへ直接つなぐ。
import path from 'node:path'
import { PrismaClient, type Prisma } from '@prisma/client'
import dotenv from 'dotenv'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

/** データベースにつないで処理を行い、終わったら切る。データを書き換えるので、接続先がローカルでなければ止める */
export async function withDatabase<T>(run: (prisma: PrismaClient) => Promise<T>): Promise<T> {
  assertLocalDatabase(process.env.DATABASE_URL)
  const prisma = new PrismaClient()
  try {
    return await run(prisma)
  } finally {
    await prisma.$disconnect()
  }
}

/** 題名で選んだ活動報告・予定・イベント・日程調整・曲の投票を消す */
export async function deleteByTitle(prisma: PrismaClient, title: Prisma.StringFilter): Promise<void> {
  await prisma.poll.deleteMany({ where: { title } })
  await prisma.songPoll.deleteMany({ where: { title } })
  await prisma.feeSheet.deleteMany({ where: { title } })
  await prisma.post.deleteMany({ where: { title } })
  await prisma.activitySchedule.deleteMany({ where: { title } })
  await prisma.event.deleteMany({ where: { title } })
}
