// 使い方のページの動画ごとの、だれの画面で・どこから始めて・何を押すか。撮る処理は scripts/record-guide.js。
// step(n) は「ここから、n 番目の手順（src/features/guide/guide.content.ts の steps）」の印。使い方のページで、いまの手順に色を付けるのに使う
import { ADMIN, MEMBER, addSongPoll, monthlyPractice, wallClock } from './guide-data.js'

/** 日時の入力欄に入れる形（`2027-01-16T13:00`） */
const dateTime = (days, hour) => wallClock(days, hour).toISOString().slice(0, 16)

export const SCENES = {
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
      const time = page.getByLabel('開始時刻', { exact: true })
      await show(time, 0.15)
      await time.fill('13:00')
      await wait(700)
      // 土曜日は、次の手順でまとめて選ぶ
      const day = page.locator('.day-picker .day:not(:disabled):not(.sat)[aria-pressed="false"]')
      await tap(day.nth(2), { after: 500 })
      await tap(day.nth(6), { after: 700 })
      step(3)
      await tap(page.getByRole('button', { name: '土曜日をまとめて選ぶ' }), { after: 900 })
      await show(page.locator('.candidates-list'), 0.2)
      await wait(1200)
      step(4)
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
      await choose(page.getByRole('combobox', { name: '楽器' }), 'ボーカル')
      await tap(page.getByRole('button', { name: '担当に入れる' }), { after: 1300 })
      await wait(900)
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
      await tap(page.getByRole('group', { name: '演奏できる楽器' }).getByText('キーボード', { exact: true }))
      await type(page.getByLabel('自己紹介'), 'よろしくお願いします。')
      await tap(page.locator('form').filter({ has: page.locator('#profile-name') }).getByRole('button', { name: /保存/ }), { after: 1300 })
      await wait(300)
    },
  },
  assistant: {
    as: MEMBER,
    from: () => '/',
    play: async ({ page, type, tap, step, wait }) => {
      step(1)
      await tap(page.getByRole('button', { name: 'AIに頼む: まだ答えていない予定の出欠を答えたい' }).first(), { after: 300 })
      await page.getByText('どれにしますか。').waitFor()
      await wait(900)
      step(3)
      await type(page.getByLabel('頼みたいこと'), '参加で')
      await tap(page.getByRole('button', { name: '頼む', exact: true }), { after: 300 })
      await page.getByText('終わりました。').waitFor()
      await wait(1500)
    },
  },
  'assistant-report': {
    as: ADMIN,
    from: () => '/assistant',
    play: async ({ page, type, tap, show, step, wait }, { files, past }) => {
      step(1)
      const text = page.getByLabel('頼みたいこと')
      const ask = page.getByRole('button', { name: '頼む', exact: true })
      await tap(page.getByRole('button', { name: '〇〇の活動報告を作って' }), { after: 900 })
      // 〇〇 が選ばれているので、打つと置き換わる
      await page.keyboard.type(past.title, { delay: 90 })
      await wait(500)
      await tap(ask, { after: 300 })
      await page.getByText('当日の様子と、写真・動画をください。').waitFor()
      step(2)
      await wait(900)
      const input = page.getByLabel('写真', { exact: true })
      await show(input)
      await input.setInputFiles(files.slice(0, 2))
      await wait(1500)
      await type(text, 'これで公開して')
      step(3)
      await tap(ask, { after: 300 })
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
    play: async ({ page, tap, show, step, wait }) => {
      step(1)
      await show(page.locator('.board-table'), 0.15)
      await wait(900)
      await tap(page.getByRole('link', { name: '日程を決める' }), { after: 1200 })
      await tap(page.getByRole('radio', { name: / 13:00/ }).nth(1), { after: 700 })
      step(2)
      await tap(page.getByRole('button', { name: 'この日程に決める' }), { after: 1500 })
      await wait(800)
    },
  },
  'schedule-new': {
    as: ADMIN,
    from: () => '/schedule',
    play: async ({ page, tap, type, step, wait }) => {
      step(1)
      await tap(page.getByRole('link', { name: '活動の予定を登録する' }).first(), { after: 900 })
      step(2)
      await type(page.getByLabel('題名'), monthlyPractice(70))
      const date = page.getByLabel('日時')
      await tap(date, { after: 200 })
      await date.fill(dateTime(70, 13))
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
    from: () => '/',
    play: async ({ page, tap, show, step, wait }, { files }) => {
      step(1)
      await tap(page.getByRole('link', { name: '報告を書く' }).first(), { after: 1300 })
      step(2)
      const photos = page.locator('input[type="file"]').first()
      await show(photos)
      await photos.setInputFiles(files.slice(0, 2))
      await wait(1800)
      step(4)
      await tap(page.getByRole('button', { name: /公開/ }).first(), { after: 1800 })
      await wait(900)
    },
  },
}
