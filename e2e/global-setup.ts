import type { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { deleteByTitle, withDatabase } from './database'
import { E2E_PASSWORD, E2E_PREFIX, E2E_USERS } from './users'

/** 「日程を決める」画面にいつも出す店。空きは scripts/lib/dev-studios.js が決めている */
const USUAL_STUDIOS = ['studiol-673', 'studiol-682', '246-11']

/** E2E テストの準備。固定パスワードの利用者と、見本のデータを作る */
async function globalSetup() {
  // 代役に向いていないと、テストのたびに本物の予約サイトを読む
  if (!process.env.STUDIO_DEV_ENDPOINT?.startsWith('http://localhost:')) throw new Error('STUDIO_DEV_ENDPOINT を http://localhost:3901/studios にしてください（.env.example）')
  await withDatabase(async (prisma) => {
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

    await createSamples(prisma)
  })
}

/**
 * 一覧と個別ページを確かめるための見本（活動報告・予定・ライブ・日程調整を1件ずつ）。
 * 開発用の初期データ（npm run dev:seed）に頼らず、空のデータベース（CI）でも同じ結果にする。
 * 題名を E2E_PREFIX で始めるので、後始末（global-teardown.ts）で消える。
 */
async function createSamples(prisma: PrismaClient): Promise<void> {
  // AI の使用量は、サイト全体で1週間の上限がある。繰り返しテストしても上限に達しないように、数え直す
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'assistant-site-week:' } } })
  // 登録・再設定のメールにも、1日の上限がある
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'mail-' } } })
  // 自動バックアップは1日1回なので、同じ日に繰り返しテストしても、また動くようにする
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'backup-' } } })
  // ログインせずに日程調整へ答えられる回数にも、1時間の上限がある
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'poll-guest:' } } })
  // 曲名の候補（1人1日500回まで）
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'song-suggest:' } } })

  // スタジオの空き（1人1日300件まで）と、いつも出す店
  await prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'studio-openings' } } })
  await prisma.usualStudio.createMany({ data: USUAL_STUDIOS.map((id, i) => ({ id, createdAt: new Date(Date.now() + i) })), skipDuplicates: true })

  await deleteByTitle(prisma, { startsWith: `${E2E_PREFIX}見本` })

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
    data: { title: `${E2E_PREFIX}見本のライブ`, content: '見本のライブです。', date: daysLater(40, 18), locationName: 'ライブハウス（見本）', userId: admin.id },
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
