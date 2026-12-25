import { createHash } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import dotenv from 'dotenv'
import path from 'path'
import { assertLocalDatabase } from '../scripts/lib/assert-local-database.js'
import { E2E_LINK_TOKENS, E2E_PASSWORD, E2E_PREFIX, E2E_USERS } from './users'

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

    await createSamples(prisma)
  } finally {
    await prisma.$disconnect()
  }
}

/**
 * 一覧と個別ページを確かめるための見本（活動報告・予定・イベント・日程調整を1件ずつ）。
 * 開発用の初期データ（npm run dev:seed）に頼らず、空のデータベース（CI）でも同じ結果にする。
 * 題名を E2E_PREFIX で始めるので、後始末（global-teardown.ts）で消える。
 */
async function createSamples(prisma: PrismaClient): Promise<void> {
  const title = { startsWith: `${E2E_PREFIX}見本` }
  await prisma.poll.deleteMany({ where: { title } })
  await prisma.post.deleteMany({ where: { title } })
  await prisma.activitySchedule.deleteMany({ where: { title } })
  await prisma.event.deleteMany({ where: { title } })

  const admin = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.siteAdmin.email }, select: { id: true } })
  // 日時は「日本時刻の数字を UTC として保存」する決まり（src/lib/wallclock.ts）。日付だけ先へ送るので、時刻の数字はそのまま使える
  const daysLater = (days: number, hour: number) => {
    const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
    date.setUTCHours(hour, 0, 0, 0)
    return date
  }
  await prisma.post.create({
    data: { title: `${E2E_PREFIX}見本の活動報告`, content: '見本の本文です。\n2行目です。', youtubeUrls: [], videoUrls: [], images: [], status: 'published', userId: admin.id },
  })
  await prisma.activitySchedule.create({
    data: { title: `${E2E_PREFIX}見本の練習`, content: '見本の予定です。', date: daysLater(20, 13), location: 'スタジオ（見本）', userId: admin.id },
  })
  await prisma.event.create({
    data: { title: `${E2E_PREFIX}見本のライブ`, content: '見本のイベントです。', date: daysLater(40, 18), locationName: 'ライブハウス（見本）', userId: admin.id },
  })
  await prisma.poll.create({
    data: {
      title: `${E2E_PREFIX}見本の日程調整`,
      kind: 'activity',
      userId: admin.id,
      options: { create: [{ startsAt: daysLater(30, 13) }, { startsAt: daysLater(31, 18) }] },
    },
  })
}

export default globalSetup
