// 使い方のページの動画ごとの、だれの画面で・どこから始めて・何を押すか。撮る処理は scripts/record-guide.js。
// step(n) は「ここから、n 番目の手順（src/features/guide/guide.content.ts の steps）」の印。使い方のページで、いまの手順に色を付けるのに使う
import { ADMIN, MEMBER, addFees, addLive, addLiveReport, addPastLive, addSongPoll, addTasks, makeSiteAdmin, monthlyPractice, wallClock } from './guide-data.js'

/** 日時の入力欄に入れる形（`2027-01-16T13:00`） */
const dateTime = (days, hour) => wallClock(days, hour).toISOString().slice(0, 16)

const menu = (page, name) => page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name, exact: true })

export const SCENES = {
  start: {
    newPhone: true,
    // ホームの上には、実在の人の写真が出る
    from: () => '/posts',
    play: async ({ page, tap, point, step, wait, signIn }) => {
      step(1)
      await tap(menu(page, '新規登録'), { after: 1000 })
      // この先は Google の画面。戻ってくると「はじめの設定」が出る
      await point(page.getByRole('button', { name: 'Google で登録' }))
      await signIn(MEMBER)
      await page.goto('/start')
      step(3)
      await wait(900)
      await tap(page.getByRole('button', { name: '設定する' }), { after: 1500 })
      await page.getByText('設定が終わりました。').waitFor()
      await wait(900)
    },
  },
  attendance: {
    as: MEMBER,
    from: () => '/',
    play: async ({ page, tap, step, wait }) => {
      step(1)
      await wait(600)
      const buttons = page.getByRole('group', { name: '定期練習の出欠' }).first()
      step(2)
      await tap(buttons.getByRole('button', { name: '○ 参加' }), { after: 1200 })
      step(3)
      await tap(page.getByRole('link', { name: '定期練習' }).first(), { after: 900 })
      await page.getByRole('heading', { name: '定期練習' }).waitFor()
      await wait(1500)
    },
  },
  'poll-answer': {
    as: MEMBER,
    from: () => '/polls',
    play: async ({ page, tap, type, show, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: monthlyPractice(38) }), { after: 900 })
      await tap(page.getByRole('link', { name: '出欠を入力する' }), { after: 900 })
      const rows = page.getByRole('radiogroup')
      for (const [index, mark] of ['yes', 'yes', 'maybe'].entries()) await tap(rows.nth(index).locator(`label.${mark}`), { after: 250 })
      await type(page.getByLabel('コメント'), '最後の日は19時から')
      step(2)
      await tap(page.getByRole('button', { name: '入力する', exact: true }), { after: 1200 })
      await show(page.locator('.board-table'), 0.2)
      await wait(1500)
    },
  },
  'poll-new': {
    as: MEMBER,
    from: () => '/polls',
    play: async ({ page, tap, type, show, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: '日程調整を作る' }).first(), { after: 900 })
      await type(page.getByLabel('題名'), '新曲の練習')
      step(2)
      const time = (label) => page.locator('.time-choices label').filter({ hasText: label })
      await show(page.locator('.time-choices').first(), 0.15)
      await tap(time('3時間'), { after: 500 })
      await tap(time('15:00〜18:00'), { after: 500 })
      await tap(time('18:00〜21:00'), { after: 700 })
      // 土曜日は、次の手順でまとめて選ぶ
      const day = page.locator('.day-picker .day:not(:disabled):not(.sat)[aria-pressed="false"]')
      await tap(day.nth(2), { after: 500 })
      await tap(day.nth(6), { after: 700 })
      step(3)
      await tap(time('15:00〜18:00'), { after: 500 })
      await tap(page.getByRole('button', { name: '土曜日をまとめて選ぶ' }), { after: 900 })
      await show(page.locator('.candidates-list'), 0.2)
      await wait(1200)
      step(4)
      await tap(page.getByRole('radiogroup', { name: '懇親会' }).getByText('あり'), { after: 700 })
      await tap(page.getByRole('button', { name: '作成する' }), { after: 1200 })
      step(5)
      await tap(page.getByRole('button', { name: '案内文をコピー' }), { after: 1200 })
    },
  },
  songs: {
    as: MEMBER,
    prepare: addSongPoll,
    from: () => '/songs',
    play: async ({ page, tap, type, show, choose, step, wait }) => {
      // 動画の検索は、つないだチャンネルが要るので、見つかった形だけを見せる
      await page.route('**/api/youtube/search?**', (route) =>
        route.fulfill({ json: { videos: [{ url: 'https://www.youtube.com/watch?v=xxxxxxxxxxx', title: '放課後リフレイン（公式）', channel: '架空バンド' }] } })
      )
      step(1)
      await tap(page.getByRole('link', { name: '春のライブの曲' }), { after: 900 })
      step(2)
      await tap(page.getByRole('link', { name: '候補を出す »' }), { after: 800 })
      await type(page.getByLabel('曲名', { exact: true }), 'ほうかご')
      await tap(page.getByRole('option', { name: /^放課後リフレイン/ }), { after: 1100 })
      const add = page.getByRole('button', { name: '候補に足す' })
      await show(add)
      await tap(add, { after: 1300 })
      step(3)
      const votes = page.getByRole('radiogroup', { name: / への票$/ })
      await votes.first().waitFor()
      for (const [index, mark] of ['best', 'good', 'good', 'fair'].entries()) await tap(votes.nth(index).locator(`label.${mark}`), { after: 250 })
      await tap(page.getByRole('button', { name: '投票を保存' }), { after: 1200 })
      step(4)
      await tap(page.getByRole('button', { name: /^朝焼けドライブ.* の担当と投票した人$/ }), { after: 900 })
      await choose(page.getByRole('combobox', { name: '楽器' }), '🎤\u00a0ボーカル')
      await tap(page.getByRole('button', { name: '担当に入れる' }), { after: 1300 })
      await wait(900)
    },
  },
  'song-parts': {
    as: MEMBER,
    prepare: async (prisma, data) => {
      await addLive(prisma, data)
      await addPastLive(prisma, data)
    },
    from: () => '/events',
    play: async ({ page, tap, choose, show, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: '春のライブ' }).first(), { after: 900 })
      await choose(page.getByRole('combobox', { name: '担当に入る曲' }), '朝焼けドライブ')
      await choose(page.getByRole('combobox', { name: '楽器' }), '🎤\u00a0ボーカル')
      await tap(page.getByRole('button', { name: '担当に入る', exact: true }), { after: 1200 })
      step(2)
      await show(page.getByRole('button', { name: '朝焼けドライブ のボーカルから外れる' }), 0.4)
      await tap(page.getByRole('button', { name: '朝焼けドライブ のボーカルから外れる' }), { after: 1300 })
      step(3)
      await tap(menu(page, '曲'), { after: 900 })
      await show(page.locator('.played-songs'), 0.3)
      await wait(1500)
    },
  },
  'own-songs': {
    as: MEMBER,
    prepare: (prisma, data) => addLiveReport(prisma, data, { 雨あがりの街: 2, 放課後メロディ: 14 }),
    from: () => '/profile',
    play: async ({ page, tap, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: '自分の演奏 »' }), { after: 1300 })
      step(2)
      await tap(page.getByRole('button', { name: /放課後メロディ/ }), { after: 3000 })
      step(3)
      await tap(menu(page, 'メンバー'), { after: 900 })
      await tap(page.getByRole('link', { name: 'みなみ', exact: true }), { after: 900 })
      await tap(page.getByRole('link', { name: 'みなみ さんの演奏 »' }), { after: 1300 })
      await wait(600)
    },
  },
  'own-tasks': {
    as: MEMBER,
    prepare: addTasks,
    from: ({ practice }) => `/activity-schedules/${practice.id}`,
    play: async ({ page, tap, show, step, wait }) => {
      const tasks = page.locator('#tasks')
      step(1)
      await tap(tasks.getByRole('button', { name: '「スタジオの予約」の担当に入る' }), { after: 1100 })
      await tap(tasks.getByRole('button', { name: '「写真の撮影」の担当に入る' }), { after: 1100 })
      step(2)
      await tap(tasks.getByRole('button', { name: '「スタジオの予約」を済みにする' }), { after: 1300 })
      step(3)
      await tap(menu(page, 'ホーム'), { after: 900 })
      await show(page.getByText('写真の撮影').first(), 0.4)
      await wait(1500)
    },
  },
  fees: {
    as: MEMBER,
    prepare: addFees,
    from: () => '/',
    play: async ({ page, tap, show, step, wait }) => {
      step(1)
      const own = page.getByRole('link', { name: '定期練習のスタジオ代' }).first()
      await show(own, 0.4)
      await wait(1200)
      await tap(own, { after: 1800 })
      step(4)
      await tap(menu(page, '集金'), { after: 1100 })
      await show(page.locator('.fee-table'), 0.4)
      await wait(1500)
    },
  },
  calendar: {
    as: MEMBER,
    from: () => '/profile',
    play: async ({ page, tap, show, point, step, wait }) => {
      // 手元のサイトの URL を写さない
      await page.getByLabel('カレンダーの URL').evaluate((input) => Object.assign(input, { value: 'https://bold-osaka-keion.fyi/api/calendar/（自分だけの文字）' }))
      step(1)
      await show(page.locator('#calendar h2'), 0.2)
      await wait(900)
      step(2)
      await point(page.getByRole('link', { name: 'iPhone のカレンダーに登録' }))
      step(3)
      await tap(page.getByRole('button', { name: 'URL をコピー' }), { after: 1500 })
      await wait(600)
    },
  },
  push: {
    as: MEMBER,
    newPhone: true,
    from: () => '/',
    play: async ({ page, tap, show, step, wait }) => {
      step(1)
      await wait(600)
      await tap(page.getByRole('button', { name: '設定する' }), { after: 1500 })
      step(3)
      await tap(menu(page, 'マイページ'), { after: 900 })
      await show(page.getByRole('heading', { name: 'スマホの通知' }), 0.3)
      await page.getByText('この端末: オン').waitFor()
      await wait(1800)
    },
  },
  invite: {
    as: MEMBER,
    from: () => '/users',
    play: async ({ page, tap, show, step, wait }) => {
      // 手元のサイトの QR コードを写さない（読む人がいるかもしれない）
      await page.locator('.invite svg').evaluate((code) => (code.style.filter = 'blur(5px)'))
      step(1)
      await wait(500)
      await tap(page.getByRole('button', { name: '招待の文面をコピー' }), { after: 1500 })
      step(2)
      await show(page.locator('.invite'), 0.35)
      await wait(1800)
    },
  },
  posts: {
    as: MEMBER,
    from: () => '/posts',
    play: async ({ page, tap, type, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: monthlyPractice(-5) }).first(), { after: 1100 })
      await tap(page.getByRole('link', { name: '写真 1 を開く' }), { after: 1100 })
      const viewer = page.getByRole('dialog')
      await viewer.evaluate((element) => element.querySelector('.viewer-track')?.scrollBy({ left: window.innerWidth, behavior: 'smooth' }))
      await wait(1200)
      await tap(viewer.getByRole('button', { name: '閉じる' }), { after: 700 })
      step(2)
      await tap(page.getByRole('button', { name: /いいね/ }), { after: 800 })
      await type(page.locator('#comment-content'), 'おつかれさま！')
      await tap(page.getByRole('button', { name: 'コメントする' }), { after: 1300 })
    },
  },
  profile: {
    as: MEMBER,
    from: () => '/',
    play: async ({ page, tap, type, step, wait }) => {
      await tap(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'マイページ' }), { after: 1000 })
      step(2)
      await tap(page.getByRole('group', { name: '演奏できる楽器' }).getByText('🎹 キーボード', { exact: true }))
      await type(page.getByLabel('自己紹介'), 'よろしくお願いします。')
      await tap(page.locator('form').filter({ has: page.locator('#profile-name') }).getByRole('button', { name: /保存/ }), { after: 1300 })
      await wait(300)
    },
  },
  assistant: {
    as: MEMBER,
    from: () => '/',
    play: async ({ page, tap, step, wait }) => {
      step(1)
      await tap(page.getByRole('button', { name: 'AIに頼む: まだ答えていない予定の出欠を答えたい' }).first(), { after: 300 })
      const attend = page.getByRole('button', { name: '参加', exact: true })
      await attend.waitFor()
      await wait(900)
      step(3)
      await tap(attend, { after: 300 })
      await page.getByText('終わりました。').waitFor()
      await wait(1500)
    },
  },
  'assistant-report': {
    as: ADMIN,
    from: () => '/assistant',
    play: async ({ page, type, tap, show, step, wait }, { files }) => {
      step(1)
      await tap(page.getByRole('button', { name: '活動報告を作って', exact: true }), { after: 300 })
      const text = page.getByRole('group', { name: /当日の様子は？/ }).getByRole('textbox')
      await text.waitFor()
      step(2)
      await wait(900)
      await type(text, '新曲を通しで合わせた')
      const input = page.getByLabel('写真を選ぶ', { exact: true })
      await show(input)
      await input.setInputFiles(files.slice(0, 2))
      await wait(1500)
      step(3)
      await tap(page.getByRole('button', { name: '答える', exact: true }), { after: 300 })
      await page.getByRole('region', { name: '実行する前の確認' }).waitFor()
      await wait(1200)
      step(4)
      await tap(page.getByRole('button', { name: '実行する' }), { after: 1800 })
      await wait(600)
    },
  },
  'poll-decide': {
    as: ADMIN,
    from: ({ poll }) => `/polls/${poll.id}`,
    play: async ({ page, tap, type, show, step, wait }) => {
      step(1)
      await show(page.locator('.poll-top'), 0.15)
      await wait(900)
      await tap(page.getByRole('link', { name: 'この日に決める »' }).first(), { after: 1500 })
      step(2)
      const studio = page.getByRole('list', { name: 'いつもの店' }).getByRole('listitem').first()
      await studio.getByText('空き', { exact: true }).waitFor()
      await show(page.locator('.studios'), 0.1)
      await wait(1800)
      await tap(studio.getByRole('button', { name: 'ここにする' }), { after: 1200 })
      step(3)
      await type(page.getByLabel('ほかの店を探す'), '梅田')
      const found = page.getByRole('list', { name: '探した店' }).getByRole('listitem').first()
      await found.getByText('空き', { exact: true }).waitFor()
      await show(found, 0.3)
      await wait(1800)
      step(4)
      const booking = page.getByRole('radiogroup', { name: 'スタジオの予約' })
      await show(booking, 0.4)
      await tap(booking.getByText('これから'), { after: 1000 })
      step(5)
      await tap(page.getByRole('button', { name: 'この日程に決める' }), { after: 900 })
      // 確かめの窓が出る。「決める」と答える
      await tap(page.getByRole('alertdialog').getByRole('button', { name: '決める' }), { after: 1500 })
      await wait(800)
    },
  },
  'schedule-new': {
    as: ADMIN,
    from: () => '/activity-schedules',
    play: async ({ page, tap, type, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: '練習を登録する' }).first(), { after: 900 })
      step(2)
      await type(page.getByLabel('題名'), monthlyPractice(70))
      const date = page.getByLabel('日時')
      await tap(date, { after: 200 })
      await date.fill(dateTime(70, 13))
      await wait(400)
      await page.getByLabel('終わりの時刻').fill('17:00')
      await wait(600)
      // 前に使った場所
      await tap(page.getByRole('button', { name: 'スタジオ 梅田', exact: true }), { after: 700 })
      step(3)
      await tap(page.locator('form').filter({ has: page.locator('#schedule-title') }).locator('button.btn-primary'), { after: 1500 })
      await wait(600)
    },
  },
  tasks: {
    as: ADMIN,
    from: ({ practice }) => `/activity-schedules/${practice.id}`,
    play: async ({ page, tap, show, choose, step, wait }) => {
      const tasks = page.locator('#tasks')
      step(1)
      await tap(tasks.getByText('準備を足す'), { after: 900 })
      await tap(tasks.getByRole('button', { name: '足す', exact: true }), { after: 1100 })
      step(2)
      await tap(tasks.getByText('担当を決める', { exact: true }), { after: 800 })
      await choose(tasks.getByRole('combobox', { name: 'スタジオの予約' }), 'けんた')
      await choose(tasks.getByRole('combobox', { name: '写真の撮影' }), 'みなみ')
      await tap(tasks.getByRole('button', { name: '担当を保存する' }), { after: 1200 })
      step(4)
      const done = tasks.getByRole('button', { name: '「スタジオの予約」を済みにする' })
      await show(done, 0.3)
      await tap(done, { after: 1200 })
      await wait(900)
    },
  },
  'fees-new': {
    as: ADMIN,
    from: ({ practice }) => `/activity-schedules/${practice.id}`,
    play: async ({ page, tap, type, show, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: /参加する人から集金する/ }), { after: 1100 })
      step(2)
      await type(page.getByLabel('金額', { exact: true }), '1500')
      await show(page.locator('.fee-people'), 0.4)
      await wait(1100)
      step(4)
      await tap(page.getByRole('button', { name: '作成する' }), { after: 1500 })
      step(5)
      await tap(page.getByRole('button', { name: /みなみ.*受け取った/ }), { after: 1400 })
      step(7)
      await tap(page.getByRole('button', { name: '文面をコピー' }), { after: 1000 })
    },
  },
  report: {
    as: ADMIN,
    // 練習した曲に、次のライブの課題曲が入る
    prepare: addLive,
    from: () => '/',
    play: async ({ page, tap, type, show, step, wait }, { files }) => {
      step(1)
      await tap(page.getByRole('link', { name: '報告を書く' }).first(), { after: 1300 })
      step(2)
      // 本文の「当日の様子」の、すぐ下の行に書く
      const body = page.getByLabel('本文')
      const lines = (await body.inputValue()).split('\n')
      await type(body, '新曲を通しで合わせた。', (lines.indexOf('📝 当日の様子') + 1.5) / lines.length)
      const photos = page.locator('input[type="file"]').first()
      await show(photos)
      await photos.setInputFiles(files.slice(0, 2))
      await wait(1800)
      step(4)
      await tap(page.getByRole('button', { name: /公開/ }).first(), { after: 900 })
      // 確かめの窓が出る。「公開する」と答える
      await tap(page.getByRole('alertdialog').getByRole('button', { name: '公開する' }), { after: 1800 })
      await wait(900)
    },
  },
  'songs-decide': {
    as: ADMIN,
    prepare: async (prisma, data) => {
      await addSongPoll(prisma, data)
      await prisma.event.create({ data: { title: '夏のライブ', content: '', date: wallClock(150, 17), locationName: 'ライブハウス 心斎橋', userId: data.users[0].id } })
    },
    from: () => '/songs',
    play: async ({ page, tap, choose, show, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: '曲の投票を作る' }), { after: 900 })
      const live = page.getByRole('combobox', { name: 'ライブ' })
      await choose(live, (await live.locator('option', { hasText: '夏のライブ' }).innerText()).trim())
      const deadline = page.getByLabel('投票の締切')
      await tap(deadline, { after: 200 })
      await deadline.fill(dateTime(30, 0).slice(0, 10))
      await wait(700)
      await tap(page.getByRole('button', { name: '作成する' }), { after: 1300 })
      step(4)
      await tap(menu(page, '曲'), { after: 900 })
      await tap(page.getByRole('link', { name: '春のライブの曲' }), { after: 900 })
      await tap(page.getByRole('link', { name: '曲を決める' }), { after: 1000 })
      await tap(page.getByRole('checkbox', { name: /雨あがりの街/ }), { after: 900 })
      step(5)
      await tap(page.getByRole('button', { name: 'この曲に決める' }), { after: 900 })
      // 確かめの窓が出る。「決める」と答える
      await tap(page.getByRole('alertdialog').getByRole('button', { name: '決める' }), { after: 1500 })
      // ライブのページに移り、課題曲に入っている
      await show(page.getByRole('heading', { name: '課題曲' }), 0.3)
      await wait(900)
    },
  },
  video: {
    as: ADMIN,
    prepare: makeSiteAdmin,
    // 動画の送り先を YouTube にしておく
    setup: async (page) => {
      await page.goto('/posts/videos')
      await page.getByRole('button', { name: 'YouTube とつなぐ' }).click()
      await page.getByText('YouTube とつなぎました').waitFor()
    },
    from: ({ report }) => `/posts/${report.id}/edit`,
    play: async ({ page, point, show, tap, step, wait }) => {
      step(1)
      const input = page.getByLabel('動画を選ぶ', { exact: true })
      // 欄そのものは隠してある。見えているボタンを指す
      await point(page.getByText('動画を選ぶ', { exact: true }), 0.5)
      // 渡し終わるころには、もう送り始めている。渡している間は次の1枚が撮れないので、注意書きが薄いまま止まらないように、はじめから濃く出す
      await page.addStyleTag({ content: '.note { animation: none !important; }' })
      step(3)
      await input.setInputFiles({ name: '通し練習.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(24 * 1024 * 1024, 7) })
      const sent = page.getByText(/送信済み（/)
      await sent.waitFor()
      await show(sent, 0.4)
      await wait(1300)
      await tap(page.getByRole('button', { name: '更新する' }), { after: 1800 })
      await show(page.getByRole('button', { name: /^YouTube の動画 1/ }), 0.4)
      await wait(900)
    },
  },
  'video-songs': {
    as: ADMIN,
    prepare: addLiveReport,
    from: ({ report }) => `/posts/${report.id}`,
    play: async ({ page, tap, show, step, wait }) => {
      step(1)
      await tap(page.getByRole('button', { name: '動画に曲を付ける' }), { after: 900 })
      step(2)
      await tap(page.getByRole('button', { name: '動画 1を再生する' }), { after: 2200 })
      const editor = page.getByRole('group', { name: '動画 1 の曲' })
      await tap(editor.getByRole('button', { name: '雨あがりの街', exact: true }), { after: 2500 })
      step(3)
      await tap(editor.getByRole('button', { name: '放課後メロディ', exact: true }), { after: 1200 })
      const save = page.getByRole('button', { name: '曲を保存' })
      await show(save, 0.6)
      await tap(save, { after: 1500 })
      await wait(600)
    },
  },
  members: {
    as: ADMIN,
    prepare: makeSiteAdmin,
    from: () => '/',
    play: async ({ page, tap, show, choose, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: 'メンバーの管理' }), { after: 1100 })
      await wait(900)
      const row = page.getByRole('listitem').filter({ hasText: 'そうた' })
      await choose(row.getByRole('combobox', { name: '役割:' }), '管理者')
      await tap(row.getByRole('button', { name: '変更' }), { after: 1300 })
      await show(row, 0.4)
      await wait(700)
      step(2)
      await show(page.getByText('予定と活動報告の作成・編集'), 0.4)
      await wait(1800)
    },
  },
}
