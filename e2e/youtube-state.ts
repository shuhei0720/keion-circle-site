// YouTube の接続と動画の記録を、まっさらに戻す（テスト用。ローカルのデータベースだけ）。
import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import path from 'node:path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

export async function resetYouTube(): Promise<void> {
  assertLocalDatabase(process.env.DATABASE_URL)
  const prisma = new PrismaClient()
  try {
    await prisma.youTubeConnection.deleteMany()
    await prisma.youTubeVideo.deleteMany()
  } finally {
    await prisma.$disconnect()
  }
}
