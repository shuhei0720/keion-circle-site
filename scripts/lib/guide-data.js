// 使い方のページの動画を撮るための、見本のデータと絵。実在の人の名前・写真は使わない。
import { execFileSync } from 'node:child_process'
import { createECDH, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import sharp from 'sharp'

export const PASSWORD = 'guide-password'
export const MEMBER = 'guide-sakura@example.com'
export const ADMIN = 'guide-kenta@example.com'

const NAMES = [
  ['guide-kenta', 'けんた', 'admin', ['エレキギター']],
  ['guide-sakura', 'さくら', 'member', ['ボーカル']],
  ['guide-minami', 'みなみ', 'member', ['ベース']],
  ['guide-sota', 'そうた', 'member', ['ドラム']],
  ['guide-hana', 'はな', 'member', ['キーボード']],
  ['guide-riku', 'りく', 'member', ['アコースティックギター']],
]

/** 今日（日本時刻）から days 日後の hour 時。予定の日時は、日本時刻の数字をそのまま UTC として保存する（src/lib/wallclock.ts） */
export function wallClock(days, hour) {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000)
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days, hour))
}

/** 楽器の絵を描いた、見本の写真 */
function picture(background, floor, drawing) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <rect width="1200" height="900" fill="${background}"/><rect y="640" width="1200" height="260" fill="${floor}"/>${drawing}</svg>`)
}

const guitar = (x, body) => `<g transform="translate(${x} 0) rotate(8 0 500)"><rect x="-14" y="150" width="28" height="360" fill="#5b3a21"/><rect x="-26" y="90" width="52" height="74" rx="8" fill="#3a2414"/>
  <circle cx="0" cy="500" r="92" fill="${body}"/><circle cx="0" cy="640" r="124" fill="${body}"/><rect x="-46" y="560" width="92" height="26" rx="6" fill="#222"/><rect x="-46" y="640" width="92" height="26" rx="6" fill="#222"/></g>`
const amp = (x) => `<g transform="translate(${x} 430)"><rect width="300" height="300" rx="14" fill="#2b2b33"/><rect x="18" y="74" width="264" height="208" rx="8" fill="#4a4a56"/><circle cx="150" cy="178" r="84" fill="#33333d"/><circle cx="150" cy="178" r="30" fill="#5c5c6a"/><rect x="18" y="20" width="264" height="36" rx="6" fill="#c9b27a"/></g>`
const drums = `<g><ellipse cx="600" cy="600" rx="190" ry="190" fill="#b9382f"/><ellipse cx="600" cy="600" rx="160" ry="160" fill="#f3efe6"/><rect x="330" y="400" width="190" height="120" rx="14" fill="#b9382f"/><rect x="680" y="400" width="190" height="120" rx="14" fill="#b9382f"/>
  <ellipse cx="425" cy="400" rx="95" ry="26" fill="#f3efe6"/><ellipse cx="775" cy="400" rx="95" ry="26" fill="#f3efe6"/><ellipse cx="250" cy="300" rx="130" ry="20" fill="#e0b84a"/><ellipse cx="950" cy="300" rx="130" ry="20" fill="#e0b84a"/><rect x="246" y="300" width="8" height="440" fill="#888"/><rect x="946" y="300" width="8" height="440" fill="#888"/></g>`

/** その日の月を入れた題名（「2月の練習」）。撮り直す時期が変わっても、日付と食い違わない */
export const monthlyPractice = (days) => `${wallClock(days, 0).getUTCMonth() + 1}月の練習`

const PICTURES = [
  picture('#3d2a78', '#231746', drums),
  picture('#e9d9b6', '#b08a5a', guitar(430, '#c8452f') + amp(640)),
  picture('#2f5f7a', '#1d3c4e', guitar(360, '#e0b84a') + guitar(800, '#7fb069')),
]

const REPORT_BODY = '新しい曲を通しで3回合わせました。\nサビ前のキメがそろってきています。\n\n次回はテンポを原曲に戻して合わせます。'

/** 見本の写真を、保存先の代役に置く。写真の URL の一覧と、フォームで選ぶためのファイルを返す */
export async function preparePictures(outDir) {
  const folder = path.join(process.env.DEV_STORAGE_DIR || '.dev-storage', 'supabase/avatars/event-reports')
  fs.mkdirSync(folder, { recursive: true })
  const urls = []
  const files = []
  for (const [index, svg] of PICTURES.entries()) {
    const jpeg = await sharp(svg).jpeg({ quality: 90 }).toBuffer()
    fs.writeFileSync(path.join(folder, `guide-${index + 1}.jpg`), jpeg)
    urls.push(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/event-reports/guide-${index + 1}.jpg`)
    files.push(path.join(outDir, `guide-${index + 1}.jpg`))
    fs.writeFileSync(files[index], jpeg)
  }
  return { urls, files }
}

/** 見本のライブの動画（36秒。見本の写真を12秒ずつ）を、保存先の代役に置く。動画と、再生する前の絵の URL を返す */
export function prepareVideo(pictureFiles) {
  const folder = path.join(process.env.DEV_STORAGE_DIR || '.dev-storage', 'r2', process.env.R2_BUCKET_NAME || 'dev-videos', 'videos')
  fs.mkdirSync(folder, { recursive: true })
  const inputs = pictureFiles.flatMap((file) => ['-loop', '1', '-t', '12', '-i', file])
  // 止まった絵だと、再生しているかが分からないので、ゆっくり横に動かす
  const moving = pictureFiles.map((_, i) => `[${i}]crop=960:540:'t*20':'180',scale=640:360,fps=15[v${i}]`)
  const joined = `${pictureFiles.map((_, i) => `[v${i}]`).join('')}concat=n=${pictureFiles.length}`
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', [...moving, joined].join(';'), '-c:v', 'libvpx-vp9', '-crf', '40', '-b:v', '0', '-row-mt', '1', path.join(folder, 'guide-live.webm')])
  fs.copyFileSync(pictureFiles[0], path.join(folder, 'guide-live.jpg'))
  const url = `${process.env.NEXT_PUBLIC_R2_PUBLIC_URL}/videos/guide-live`
  return { url: `${url}.webm`, posterUrl: `${url}.jpg`, seconds: 12 * pictureFiles.length }
}

/** 通知を受け取る端末の、見本の送り先 */
export function pushSubscription() {
  const keys = createECDH('prime256v1')
  return { endpoint: `${process.env.PUSH_DEV_ENDPOINT}/guide`, expirationTime: null, keys: { p256dh: keys.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') } }
}

/** 中身を消して、見本のデータだけにする。使う人（みんな）は作り直さない */
export async function resetData(prisma, pictureUrls) {
  await prisma.poll.deleteMany()
  await prisma.songPoll.deleteMany()
  await prisma.feeSheet.deleteMany()
  await prisma.post.deleteMany()
  await prisma.activitySchedule.deleteMany()
  await prisma.event.deleteMany()
  await prisma.videoAsset.deleteMany()
  await prisma.youTubeConnection.deleteMany()
  await prisma.youTubeVideo.deleteMany()
  await prisma.pushDevice.deleteMany()
  await prisma.rateLimit.deleteMany()

  const password = await bcrypt.hash(PASSWORD, 4)
  const users = []
  for (const [id, name, role, instruments] of NAMES) {
    const email = `${id}@example.com`
    // お知らせメールは送らない
    const data = { name, role, password, emailVerified: new Date(), emailNotifications: false, instruments: JSON.stringify(instruments), bio: '' }
    users.push(await prisma.user.upsert({ where: { email }, update: data, create: { email, ...data } }))
  }
  await prisma.user.deleteMany({ where: { id: { notIn: users.map((user) => user.id) } } })
  const [admin, , ...others] = users

  const practice = await prisma.activitySchedule.create({
    data: { title: '定期練習', content: '新しい曲を合わせます。\n持ち物: 楽器、譜面', date: wallClock(6, 13), endsAt: wallClock(6, 17), location: 'スタジオ 梅田', userId: admin.id },
  })
  await prisma.activityParticipant.createMany({ data: others.slice(0, 3).map((user) => ({ activityScheduleId: practice.id, userId: user.id })) })
  const past = await prisma.activitySchedule.create({
    data: { title: '年末の練習', content: '年内最後の練習です。', date: wallClock(-1, 13), endsAt: wallClock(-1, 17), location: 'スタジオ 梅田', userId: admin.id },
  })
  await prisma.activityParticipant.createMany({ data: users.slice(0, 5).map((user) => ({ activityScheduleId: past.id, userId: user.id })) })
  const poll = await prisma.poll.create({
    data: {
      title: monthlyPractice(38),
      description: '来られる日に ○ を付けてください。',
      kind: 'activity',
      location: 'スタジオ 梅田',
      afterParty: true,
      userId: admin.id,
      options: { create: [{ startsAt: wallClock(38, 13), endsAt: wallClock(38, 17) }, { startsAt: wallClock(39, 13), endsAt: wallClock(39, 17) }, { startsAt: wallClock(45, 18), endsAt: wallClock(45, 21) }] },
    },
    include: { options: { orderBy: { startsAt: 'asc' } } },
  })
  // 「日程を決める」画面に、いつも出す店。空きは代役（scripts/lib/dev-studios.js）が答える
  await prisma.usualStudio.deleteMany()
  await prisma.usualStudio.createMany({ data: ['studiol-673', 'studiol-682', '246-11'].map((id, i) => ({ id, createdAt: new Date(Date.now() + i) })) })
  const answers = [['yes', 'yes', 'no'], ['maybe', 'yes', 'yes'], ['no', 'yes', 'maybe'], ['yes', 'yes', 'no']]
  for (const [index, user] of others.entries()) {
    await prisma.pollResponse.create({
      data: { pollId: poll.id, userId: user.id, answers: { create: poll.options.map((option, i) => ({ optionId: option.id, value: answers[index][i] })) } },
    })
  }
  // サイトに登録していない人の回答
  await prisma.pollGuest.create({
    data: { pollId: poll.id, name: '西村', answers: { create: poll.options.map((option, i) => ({ optionId: option.id, value: ['yes', 'yes', 'no'][i] })) } },
  })

  const report = await prisma.post.create({
    data: { title: monthlyPractice(-5), content: REPORT_BODY, images: pictureUrls, videoUrls: [], youtubeUrls: [], userId: admin.id, createdAt: new Date(Date.now() - 5 * 86400_000) },
  })
  await prisma.postLike.createMany({ data: others.slice(0, 2).map((user) => ({ postId: report.id, userId: user.id })) })
  await prisma.comment.create({ data: { content: '写真ありがとう！', userId: others[1].id, postId: report.id } })
  return { users, practice, past, poll, report }
}

/** 曲の投票の見本。ほかの動画のホームに「やること」が増えないように、曲の動画を撮るときだけ足す。曲名は作ったもの */
export async function addSongPoll(prisma, { users }) {
  const [admin, , ...others] = users
  const event = await prisma.event.create({ data: { title: '春のライブ', content: '', date: wallClock(60, 17), locationName: 'ライブハウス 心斎橋', userId: admin.id } })
  const songs = [['朝焼けドライブ', 'ミナミサウンド'], ['放課後メロディ', 'ハナウタ'], ['スタートライン', 'ミナミサウンド'], ['雨あがりの街', 'リクエスト']]
  const votes = [['best', 'good', 'none', 'fair'], ['good', 'best', 'good', 'none'], ['none', 'good', 'best', 'good']]
  const poll = await prisma.songPoll.create({ data: { title: '春のライブの曲', eventId: event.id, userId: admin.id, deadline: wallClock(20, 0) } })
  for (const [index, [title, artist]] of songs.entries()) {
    const candidate = await prisma.songCandidate.create({ data: { songPollId: poll.id, title, artist, userId: others[index].id, createdAt: new Date(Date.now() - (songs.length - index) * 60_000) } })
    const rows = votes.map((values, i) => ({ candidateId: candidate.id, userId: others[i].id, value: values[index] })).filter((vote) => vote.value !== 'none')
    await prisma.songVote.createMany({ data: rows })
  }
}

const song = (title, parts) => ({ title, sheetUrl: '', youtubeUrl: '', parts: Object.entries(parts).map(([instrument, player]) => ({ instrument, player })) })

/** これからのライブ。課題曲の担当は、まだそろっていない */
export async function addLive(prisma, { users }) {
  const songs = [song('朝焼けドライブ', { vocal: '', bass: 'みなみ', drums: 'そうた' }), song('スタートライン', { vocal: 'はな', bass: '', drums: 'りく' })]
  return prisma.event.create({ data: { title: '春のライブ', content: '', date: wallClock(60, 17), locationName: 'ライブハウス 心斎橋', userId: users[0].id, songs: JSON.stringify(songs) } })
}

/** 終わったライブ */
export async function addPastLive(prisma, { users }) {
  const songs = [song('雨あがりの街', { vocal: 'さくら', bass: 'みなみ', drums: 'そうた' }), song('放課後メロディ', { vocal: 'さくら', keyboard: 'はな', drums: 'りく' })]
  return prisma.event.create({ data: { title: '秋のライブ', content: '', date: wallClock(-30, 17), locationName: 'ライブハウス 心斎橋', userId: users[0].id, songs: JSON.stringify(songs) } })
}

/** 終わったライブの、動画の付いた報告。songs は、動画のどこからどの曲が始まるか */
export async function addLiveReport(prisma, data, songs = {}) {
  const { users, pictureUrls, video } = data
  const live = await addPastLive(prisma, data)
  await prisma.videoAsset.create({ data: { url: video.url, posterUrl: video.posterUrl, width: 640, height: 360, duration: video.seconds } })
  const report = await prisma.post.create({
    data: { title: '秋のライブ', content: '来てくれたみなさん、ありがとうございました。', images: pictureUrls, videoUrls: [video.url], youtubeUrls: [], eventId: live.id, userId: users[0].id, createdAt: new Date(Date.now() - 29 * 86400_000) },
  })
  await prisma.postSong.createMany({ data: Object.entries(songs).map(([title, startSeconds]) => ({ postId: report.id, eventId: live.id, videoUrl: video.url, title, startSeconds })) })
  data.report = report
}

/** 担当の決まっていない準備 */
export async function addTasks(prisma, { practice }) {
  await prisma.scheduleTask.createMany({ data: ['スタジオの予約', '写真の撮影'].map((title, i) => ({ activityScheduleId: practice.id, title, createdAt: new Date(Date.now() + i) })) })
}

/** 払っていない人のいる集金 */
export async function addFees(prisma, { users }) {
  const [admin, ...people] = users
  const paid = [people[1].id, people[2].id]
  await prisma.feeSheet.create({
    data: {
      title: '定期練習のスタジオ代',
      direction: 'collect',
      note: '当日、けんたに現金で渡してください。',
      deadline: wallClock(6, 0),
      userId: admin.id,
      entries: { create: people.map(({ id, name }) => ({ userId: id, name, amount: 1500, ...(paid.includes(id) && { settledAt: new Date(), settledById: admin.id }) })) },
    },
  })
}

/** けんたを、メンバーの管理ができる「サイト管理者」にする */
export const makeSiteAdmin = (prisma) => prisma.user.update({ where: { email: ADMIN }, data: { role: 'site_admin' } })
