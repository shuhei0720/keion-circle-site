// ログインしていない人のトップに出す、機能の紹介の動画。形は guide-scenes.js と同じ。
// 1つの機能を短く見せるので、題名の帯とメニューは写さない（撮る処理は scripts/record-guide.js）
import { ADMIN, MEMBER, addFees, addLiveReport, addSongPoll } from './guide-data.js'

export const TOP_SCENES = {
  'top-poll': {
    as: MEMBER,
    from: ({ poll }) => `/polls/${poll.id}`,
    play: async ({ page, tap, show, wait }) => {
      await wait(900)
      await tap(page.getByRole('link', { name: '出欠を入力する' }), { after: 500 })
      const rows = page.getByRole('radiogroup')
      for (const [index, mark] of ['yes', 'yes', 'maybe'].entries()) await tap(rows.nth(index).locator(`label.${mark}`), { after: 50 })
      await tap(page.getByRole('button', { name: '入力する', exact: true }), { after: 700 })
      await show(page.locator('.board-table'), 0.2)
      await wait(700)
    },
  },
  'top-attendance': {
    as: MEMBER,
    from: () => '/activity-schedules',
    play: async ({ page, tap, show, wait }) => {
      await wait(500)
      await tap(page.getByRole('group', { name: '定期練習の出欠' }).getByRole('button', { name: '○ 参加' }), { after: 900 })
      await tap(page.getByRole('link', { name: '定期練習', exact: true }), { after: 700 })
      await page.getByRole('heading', { level: 1, name: '定期練習' }).waitFor()
      await wait(700)
      await show(page.locator('table').filter({ hasText: '未回答' }), 0.4)
      await wait(700)
    },
  },
  'top-songs': {
    as: MEMBER,
    prepare: async (prisma, data) => {
      await addSongPoll(prisma, data)
      data.songPoll = await prisma.songPoll.findFirstOrThrow()
    },
    from: ({ songPoll }) => `/songs/${songPoll.id}`,
    play: async ({ page, tap, type, show }) => {
      await page.route('**/api/youtube/search?**', (route) => route.fulfill({ json: { videos: [{ url: 'https://www.youtube.com/watch?v=xxxxxxxxxxx', title: '放課後リフレイン（公式）', channel: '架空バンド' }] } }))
      const name = page.getByLabel('曲名', { exact: true })
      await show(name, 0.3)
      await type(name, 'ほうかご')
      await tap(page.getByRole('option', { name: /^放課後リフレイン/ }), { after: 900 })
      await tap(page.getByRole('button', { name: '候補に足す' }), { after: 900 })
      const votes = page.getByRole('radiogroup', { name: / への票$/ })
      for (const [index, mark] of ['best', 'good'].entries()) await tap(votes.nth(index).locator(`label.${mark}`), { after: 50 })
      await tap(page.getByRole('button', { name: '投票を保存' }), { after: 900 })
    },
  },
  'top-own': {
    as: MEMBER,
    prepare: (prisma, data) => addLiveReport(prisma, data, { 雨あがりの街: 2, 放課後メロディ: 14 }),
    from: ({ report }) => `/posts/${report.id}`,
    play: async ({ page, tap, show, wait }) => {
      await wait(900)
      await tap(page.getByRole('button', { name: /放課後メロディ/ }), { after: 2600 })
      await show(page.getByRole('link', { name: '写真 1 を開く' }), 0.4)
      await wait(500)
      await tap(page.getByRole('link', { name: '写真 1 を開く' }), { after: 1100 })
    },
  },
  'top-fees': {
    as: ADMIN,
    prepare: async (prisma, data) => {
      await addFees(prisma, data)
      data.fees = await prisma.feeSheet.findFirstOrThrow()
    },
    from: ({ fees }) => `/fees/${fees.id}`,
    play: async ({ page, tap, show, wait }) => {
      await show(page.locator('.fee-table'), 0.4)
      await wait(700)
      for (const name of ['さくら', 'はな', 'りく']) await tap(page.getByRole('button', { name: new RegExp(`${name}.*受け取った`) }), { after: 700 })
      await wait(500)
    },
  },
  'top-ai': {
    as: ADMIN,
    from: () => '/assistant',
    play: async ({ page, type, tap, show, wait }, { files }) => {
      await wait(400)
      await tap(page.getByRole('button', { name: '活動報告を作って', exact: true }), { after: 300 })
      const text = page.getByRole('group', { name: /当日の様子は？/ }).getByRole('textbox')
      await text.waitFor()
      await wait(700)
      await type(text, '新曲を通しで合わせた')
      const photos = page.getByLabel('写真を選ぶ', { exact: true })
      await show(photos)
      await photos.setInputFiles(files.slice(0, 2))
      await wait(1000)
      await tap(page.getByRole('button', { name: '答える', exact: true }), { after: 300 })
      const confirm = page.getByRole('region', { name: '実行する前の確認' })
      await confirm.waitFor()
      await wait(900)
      await tap(page.getByRole('button', { name: '実行する' }), { after: 1500 })
    },
  },
}
