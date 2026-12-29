// ローカル開発用の初期データを投入する。
// 使い方: npm run dev:seed
// .dev-storage/ に写真（event-reports/photo-N.jpg）と動画（videos/live-X.mp4）を置いておくと、活動報告に紐づける。
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import fs from 'node:fs'
import dotenv from 'dotenv'
import { assertLocalDatabase } from './lib/assert-local-database.js'

dotenv.config({ path: '.env.local', quiet: true })
assertLocalDatabase(process.env.DATABASE_URL)

const prisma = new PrismaClient()
const PASSWORD = 'password123'

const DAY = 24 * 60 * 60 * 1000

/**
 * 今日（日本時刻）から days 日後の hour 時を返す。
 * 予定の日時は「日本時刻の数字を、そのまま UTC として保存」する（src/lib/wallclock.ts）。
 */
function wallClock(days, hour) {
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000)
  return new Date(Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() + days, hour))
}

const users = [
  { email: 'admin@example.com', name: '佐藤 健', role: 'site_admin', instruments: ['ボーカル', 'エレキギター'] },
  { email: 'admin-role@example.com', name: '鈴木 美咲', role: 'admin', instruments: ['キーボード'] },
  { email: 'test@example.com', name: '高橋 翔', role: 'member', instruments: ['ドラム'] },
  { email: 'member04@example.com', name: '田中 陽菜', role: 'member', instruments: ['ベース'] },
  { email: 'member05@example.com', name: '伊藤 大輔', role: 'member', instruments: ['エレキギター'] },
  { email: 'member06@example.com', name: '渡辺 さくら', role: 'member', instruments: ['ボーカル'] },
  { email: 'member07@example.com', name: '山本 拓海', role: 'member', instruments: ['ドラム', 'パーカッション'] },
  { email: 'member08@example.com', name: '中村 結衣', role: 'member', instruments: ['キーボード', 'ボーカル'] },
  { email: 'member09@example.com', name: '小林 蓮', role: 'member', instruments: ['ベース'] },
  { email: 'member10@example.com', name: '加藤 葵', role: 'member', instruments: ['エレキギター'] },
  { email: 'member11@example.com', name: '吉田 悠真', role: 'member', instruments: ['サックス'] },
  { email: 'member12@example.com', name: '山田 美月', role: 'member', instruments: ['ボーカル'] },
  { email: 'member13@example.com', name: '佐々木 颯', role: 'member', instruments: ['エレキギター', 'ベース'] },
  { email: 'member14@example.com', name: '松本 凛', role: 'member', instruments: ['ドラム'] },
]

const reportBody = (lines) => lines.join('\n')

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 10)

  // 作り直せるように、コンテンツだけ消す（ユーザーは upsert で維持する）
  await prisma.poll.deleteMany()
  await prisma.videoAsset.deleteMany()
  await prisma.comment.deleteMany()
  await prisma.postLike.deleteMany()
  await prisma.postParticipant.deleteMany()
  await prisma.post.deleteMany()
  await prisma.activityParticipant.deleteMany()
  await prisma.activitySchedule.deleteMany()
  await prisma.eventParticipant.deleteMany()
  await prisma.event.deleteMany()

  const created = []
  for (const u of users) {
    const data = {
      name: u.name,
      role: u.role,
      password: passwordHash,
      emailVerified: new Date(),
      instruments: JSON.stringify(u.instruments),
      bio: `${u.instruments.join('と')}を担当しています。`,
    }
    created.push(await prisma.user.upsert({ where: { email: u.email }, update: data, create: { email: u.email, ...data } }))
  }
  const [siteAdmin, admin, ...members] = created
  const everyone = created

  // 今後の活動スケジュール
  const upcoming = [
    { title: '定期練習', days: 3, hour: 13, location: 'スタジオ（梅田）', count: 8 },
    { title: '定期練習', days: 10, hour: 13, location: 'スタジオ（梅田）', count: 5 },
    { title: '新曲合わせ', days: 17, hour: 18, location: 'スタジオ（難波）', count: 3 },
  ]
  for (const s of upcoming) {
    const schedule = await prisma.activitySchedule.create({
      data: {
        title: s.title,
        content: '持ち物：楽器、譜面\n今回は新しい課題曲を中心に合わせます。',
        date: wallClock(s.days, s.hour),
        location: s.location,
        locationUrl: 'https://maps.google.com/?q=大阪駅',
        userId: admin.id,
      },
    })
    await prisma.activityParticipant.createMany({
      data: everyone.slice(0, s.count).map((u) => ({ activityScheduleId: schedule.id, userId: u.id })),
    })
    await prisma.comment.create({ data: { content: '機材は当日持っていきます。', userId: members[1].id, activityScheduleId: schedule.id } })
  }

  // 開催済みで、まだ報告が無いスケジュール
  const pastSchedule = await prisma.activitySchedule.create({
    data: {
      title: '定期練習',
      content: '年内最後の練習です。',
      date: wallClock(-2, 13),
      location: 'スタジオ（梅田）',
      userId: admin.id,
    },
  })
  await prisma.activityParticipant.createMany({
    data: everyone.slice(0, 9).map((u) => ({ activityScheduleId: pastSchedule.id, userId: u.id })),
  })

  // ライブ
  const songs = [
    {
      title: '課題曲A',
      sheetUrl: 'https://example.com/sheet-a.pdf',
      youtubeUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      parts: [
        { instrument: 'ボーカル', player: '渡辺 さくら' },
        { instrument: 'ギター', player: '伊藤 大輔' },
        { instrument: 'ベース', player: '田中 陽菜' },
        { instrument: 'ドラム', player: '高橋 翔' },
      ],
    },
    {
      title: '課題曲B',
      sheetUrl: '',
      youtubeUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
      parts: [
        { instrument: 'ボーカル', player: '山田 美月' },
        { instrument: 'キーボード', player: '中村 結衣' },
        { instrument: 'ドラム', player: '' },
      ],
    },
  ]
  const event = await prisma.event.create({
    data: {
      title: '春の発表会',
      content: 'リハーサルは 12:00 から。出演順は当日発表します。',
      date: wallClock(30, 14),
      locationName: 'ライブハウス（心斎橋）',
      locationUrl: 'https://maps.google.com/?q=心斎橋駅',
      songs: JSON.stringify(songs),
      userId: siteAdmin.id,
    },
  })
  await prisma.eventParticipant.createMany({ data: everyone.slice(0, 10).map((u) => ({ eventId: event.id, userId: u.id })) })

  // 活動報告
  const storageDir = process.env.DEV_STORAGE_DIR || '.dev-storage'
  const bucket = process.env.R2_BUCKET_NAME || 'dev-videos'
  const photo = (n) =>
    fs.existsSync(`${storageDir}/supabase/avatars/event-reports/photo-${n}.jpg`)
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/event-reports/photo-${n}.jpg`
      : null
  const video = (name) =>
    fs.existsSync(`${storageDir}/r2/${bucket}/videos/${name}.mp4`) ? `${process.env.NEXT_PUBLIC_R2_PUBLIC_URL}/videos/${name}.mp4` : null
  const compact = (list) => list.filter(Boolean)

  const posts = [
    {
      daysAgo: 4,
      title: '12月 定期練習 活動報告',
      youtube: ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'],
      videos: compact([video('live-a'), video('live-b')]),
      images: compact([photo(1), photo(2), photo(3)]),
    },
    {
      daysAgo: 11,
      title: '忘年ライブ 活動報告',
      youtube: ['https://youtu.be/aqz-KE-bpKQ'],
      videos: compact([video('live-c')]),
      images: compact([photo(4), photo(5), photo(6)]),
    },
    { daysAgo: 18, title: '12月 第1回練習 活動報告', youtube: [], videos: compact([video('live-b')]), images: compact([photo(2)]) },
    { daysAgo: 25, title: '11月 定期練習 活動報告', youtube: ['https://www.youtube.com/watch?v=jNQXAC9IVRw'], videos: [], images: compact([photo(3), photo(4)]) },
    { daysAgo: 32, title: '秋のセッション会 活動報告', youtube: [], videos: compact([video('live-a')]), images: [] },
    { daysAgo: 39, title: '11月 第1回練習 活動報告', youtube: [], videos: [], images: compact([photo(5)]) },
    { daysAgo: 46, title: '10月 定期練習 活動報告', youtube: ['https://www.youtube.com/watch?v=aqz-KE-bpKQ'], videos: [], images: [] },
    { daysAgo: 60, title: '夏合宿 活動報告', youtube: [], videos: compact([video('live-c'), video('live-a')]), images: compact([photo(1), photo(6)]) },
  ]

  for (const [index, p] of posts.entries()) {
    const createdAt = new Date(Date.now() - p.daysAgo * DAY)
    const participants = everyone.slice(0, 6 + (index % 5))
    const post = await prisma.post.create({
      data: {
        title: p.title,
        content: reportBody(
          index % 2 === 0
            ? // これまでの報告に多い書き方（見出しの絵文字・飾り線・地図の URL）。一覧の抜粋が崩れないかを、これで確かめる
              [
                p.title,
                '',
                '📅 日時',
                `  ${new Intl.DateTimeFormat('ja-JP', { dateStyle: 'long', timeZone: 'Asia/Tokyo' }).format(createdAt)}`,
                '',
                '📍 場所',
                '  スタジオ（梅田）',
                '  https://www.google.com/maps/search/?api=1&query=スタジオ（梅田）',
                '',
                '👥 参加メンバー',
                `  ${participants.map((u) => u.name).join(' / ')}`,
                '',
                '━━━━━━━━━━━━━━━━━━━',
                '📝 活動内容',
                '',
                '課題曲を通しで3回合わせました。サビ前のキメが揃ってきています。',
                '',
                '━━━━━━━━━━━━━━━━━━━',
                '💭 次回に向けて',
                '',
                '次回はテンポを原曲に戻して合わせます。',
              ]
            : [
                '# 活動報告',
                '',
                `参加メンバー：${participants.map((u) => u.name).join('、')}`,
                '',
                '課題曲を通しで3回合わせました。サビ前のキメが揃ってきています。',
                '次回はテンポを原曲に戻して合わせます。',
              ]
        ),
        youtubeUrls: p.youtube,
        videoUrls: p.videos,
        images: p.images,
        userId: admin.id,
        createdAt,
      },
    })
    await prisma.postParticipant.createMany({
      data: participants.map((u) => ({ postId: post.id, userId: u.id, status: 'participating' })),
    })
    await prisma.postLike.createMany({
      data: everyone.slice(0, (index * 3) % 11).map((u) => ({ postId: post.id, userId: u.id })),
    })
    if (index < 4) {
      await prisma.comment.createMany({
        data: [
          { content: 'おつかれさまでした！動画ありがとうございます。', userId: members[2].id, postId: post.id },
          { content: '次回も参加します。', userId: members[4].id, postId: post.id },
        ],
      })
    }
  }

  // 「日程を決める」画面に、いつも出すスタジオ
  await prisma.usualStudio.createMany({ data: ['studiol-673', 'studiol-682', '246-11'].map((id, i) => ({ id, createdAt: new Date(Date.now() + i) })), skipDuplicates: true })

  // 回答受付中の日程調整（候補3つ。メンバーの一部が回答済み。test@example.com は未回答のままにして「やること」に出す）
  const poll = await prisma.poll.create({
    data: {
      title: '2月の新曲合わせ',
      description: '新曲を2曲合わせます。来られる日に ○ を付けてください。',
      kind: 'activity',
      location: 'スタジオ（梅田）',
      deadline: wallClock(7, 23),
      userId: members[1].id,
      options: { create: [{ startsAt: wallClock(21, 13), endsAt: wallClock(21, 17) }, { startsAt: wallClock(22, 13), endsAt: wallClock(22, 17) }, { startsAt: wallClock(28, 18), endsAt: wallClock(28, 21) }] },
    },
    include: { options: { orderBy: { startsAt: 'asc' } } },
  })
  const answerPatterns = [
    ['yes', 'maybe', 'no'],
    ['yes', 'yes', 'maybe'],
    ['no', 'yes', 'yes'],
    ['yes', 'no', 'no'],
    ['maybe', 'yes', 'yes'],
    ['yes', 'yes', 'no'],
  ]
  const respondents = [siteAdmin, admin, ...members.slice(1, 5)]
  for (const [index, user] of respondents.entries()) {
    await prisma.pollResponse.create({
      data: {
        pollId: poll.id,
        userId: user.id,
        comment: index === 2 ? '28日は20時から参加できます' : null,
        answers: { create: poll.options.map((option, i) => ({ optionId: option.id, value: answerPatterns[index][i] })) },
      },
    })
  }
  // サイトに登録していない人の回答
  await prisma.pollGuest.create({
    data: { pollId: poll.id, name: '体験の西村', comment: 'ベースは借ります', answers: { create: poll.options.map((option, i) => ({ optionId: option.id, value: ['yes', 'yes', 'no'][i] })) } },
  })

  console.log(`✅ 初期データを投入しました（ユーザー ${created.length} 人、パスワードは全員 ${PASSWORD}）`)
  console.log('   サイト管理者: admin@example.com / 管理者: admin-role@example.com / メンバー: test@example.com')
}

main()
  .catch((e) => {
    console.error('エラー:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
