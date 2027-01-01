import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page } from '@playwright/test'
import { withDatabase } from './database'
import { holdScripts, loginAsAdminRole, loginAsNewMember, uniqueTitle, logOut, waitReady } from './helpers'
import { test } from './test'
import { rateLimitKey } from '@/lib/rate-limit'

// AI は代役（scripts/dev-ai.js）が、決まった言い方に決まった動きを返す。ここで確かめるのは、画面と安全装置のほう。

const log = (page: Page) => page.getByRole('log', { name: 'やり取り' })
const confirmBox = (page: Page) => page.getByRole('region', { name: '実行する前の確認' })

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

/** 小さくして出している写真の、元の写真の URL */
async function originalOf(page: Page, img: Locator): Promise<string> {
  const src = (await img.getAttribute('src'))!
  return new URL(src, page.url()).searchParams.get('url') ?? src
}

async function ask(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: '頼みたいこと' }).fill(text)
  await page.getByRole('button', { name: '頼む', exact: true }).click()
}

async function open(page: Page): Promise<void> {
  await page.goto('/assistant')
  await expect(page.getByRole('heading', { level: 1, name: 'AIに頼む' })).toBeVisible()
}

/**
 * ボタンが出て、押せる見た目になった瞬間に押す（続けて2回押した指や、前にあったボタンを押すつもりの指が、入れかわったボタンに当たったとき）。
 * 画面が描かれるのを待つと、描くのが遅いブラウザでは見逃す
 */
const pressOnceShown = (page: Page, name: string) =>
  page.evaluate((text) => {
    delete document.body.dataset.pressed
    new MutationObserver((_, observer) => {
      const shown = [...document.querySelectorAll('button')].find((button) => button.textContent === text && !button.disabled)
      if (!shown) return
      observer.disconnect()
      shown.click()
      document.body.dataset.pressed = text
    }).observe(document.body, { childList: true, subtree: true, attributeFilter: ['disabled'] })
  }, name)
const pressed = (page: Page, name: string) => expect(page.locator('body')).toHaveAttribute('data-pressed', name)

test('ホームの入力欄から頼むと、そのまま答えが返る。答えの中のリンクで移動できる', async ({ page }) => {
  await loginAsNewMember(page)
  await page.getByRole('textbox', { name: 'AIに頼みたいこと' }).fill('こんにちは')
  await page.getByRole('button', { name: 'AIに頼む', exact: true }).click()
  await page.waitForURL('/assistant')
  await expect(log(page)).toContainText('お手伝いします')
  await log(page).getByRole('link', { name: '練習の一覧' }).click()
  await page.waitForURL('/activity-schedules')
  // 戻っても、会話は残っている。頼んだことが、もう一度送られることはない
  await page.goBack()
  await expect(log(page).getByText('あなた: こんにちは')).toHaveCount(1)
})

test('画面を一度も動かさずに離れてから戻ると、一番上が見える。前のページで見ていた所のままにならない', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsNewMember(page)
  await page.goto('/assistant')
  const link = page.getByRole('link', { name: '使い方', exact: true }).first()
  await waitReady(link)
  const scrolled = () => page.evaluate(() => window.scrollY)
  // click() は、押す前に、リンクのある一番下まで画面を動かしてしまう
  await link.evaluate((element: HTMLElement) => element.click())
  await expect(page.getByRole('heading', { level: 1, name: '使い方' })).toBeVisible()
  expect(await scrolled()).toBe(0)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  expect(await scrolled()).toBeGreaterThan(1000)
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'AIに頼む' })).toBeInViewport()
  expect(await scrolled()).toBe(0)
})

test('遅い回線で、画面の準備が終わる前にホームで書いた頼みも失わない', async ({ page }) => {
  await loginAsNewMember(page)
  const release = await holdScripts(page)
  await page.goto('/', { waitUntil: 'commit' })
  await page.getByRole('textbox', { name: 'AIに頼みたいこと' }).fill('こんにちは')
  const button = page.getByRole('button', { name: 'AIに頼む', exact: true })
  await release(button)
  await button.click()
  await page.waitForURL('/assistant')
  await expect(log(page)).toContainText('お手伝いします')
})

test('遅い回線で、画面の準備が終わる前に「AIに頼む」の画面で書いた頼みも失わない', async ({ page }) => {
  await loginAsNewMember(page)
  const release = await holdScripts(page)
  await page.goto('/assistant', { waitUntil: 'commit' })
  await page.getByRole('textbox', { name: '頼みたいこと' }).fill('こんにちは')
  const button = page.getByRole('button', { name: '頼む', exact: true })
  await release(button)
  await button.click()
  await expect(log(page).getByText('あなた: こんにちは')).toHaveCount(1)
  await expect(log(page)).toContainText('お手伝いします')
})

test('ホームの「やること」の帯から頼むと、その頼みがそのまま始まる', async ({ page }) => {
  await withDatabase((prisma) => prisma.poll.create({ data: { title: uniqueTitle('ホームから頼む'), kind: 'activity', options: { create: [{ startsAt: new Date('2037-01-11T13:00:00Z') }] } } }))
  await loginAsNewMember(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'AIに頼む: まだ答えていない日程調整に答えたい', exact: true }).click()
  await page.waitForURL('/assistant')
  await expect(log(page)).toContainText('あなた: まだ答えていない日程調整に答えたい')
  await expect(log(page)).toContainText('お手伝いします')
  // 開き直しても、もう一度は送らない
  await page.reload()
  await expect(log(page).getByText('あなた: ')).toHaveCount(1)
})

test('前の頼みの確認が残っているときは、ホームから頼んでも送らず、入力欄に入れて知らせる', async ({ page }) => {
  const title = uniqueTitle('残っている確認')
  await withDatabase((prisma) => prisma.poll.create({ data: { title: uniqueTitle('ホームから頼む'), kind: 'activity', options: { create: [{ startsAt: new Date('2037-01-11T13:00:00Z') }] } } }))
  await loginAsNewMember(page)
  await open(page)
  await ask(page, `日程調整を作って「${title}」`)
  await expect(confirmBox(page)).toContainText(title)
  await page.goto('/')
  await page.getByRole('button', { name: 'AIに頼む: まだ答えていない日程調整に答えたい', exact: true }).click()
  await page.waitForURL('/assistant')
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toHaveValue('まだ答えていない日程調整に答えたい')
  const notice = page.getByText('前の頼みが途中です。')
  await expect(notice).toBeInViewport({ ratio: 1 })
  // 待っていた確認は、そのまま実行できる
  await confirmBox(page).getByRole('button', { name: '実行する' }).click()
  await expect(log(page)).toContainText('作りました。')
  await expect(notice).toBeHidden()
  await page.getByRole('button', { name: '頼む', exact: true }).click()
  await expect(log(page)).toContainText('あなた: まだ答えていない日程調整に答えたい')
})

test('返事の途中でホームから頼んでも、送らずに入力欄に入れて、見える所で知らせる', async ({ page }) => {
  await withDatabase((prisma) => prisma.poll.create({ data: { title: uniqueTitle('ホームから頼む'), kind: 'activity', options: { create: [{ startsAt: new Date('2037-01-11T13:00:00Z') }] } } }))
  await loginAsNewMember(page)
  await open(page)
  await ask(page, '長く話して')
  await expect(log(page)).toContainText('長く話します。')
  // 会話はこのタブの中で続くので、読み込み直さずに移る
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' }).click()
  await page.getByRole('button', { name: 'AIに頼む: まだ答えていない日程調整に答えたい', exact: true }).click()
  await page.waitForURL('/assistant')
  await expect(page.getByText('前の頼みが途中です。')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toHaveValue('まだ答えていない日程調整に答えたい')
  await expect(log(page).getByText('あなた: ')).toHaveCount(1)
})

test('「再試行」が残っているときにホームから頼んでも、途中の頼みを打ち切らず、見える所で知らせる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 480 })
  await withDatabase((prisma) => prisma.poll.create({ data: { title: uniqueTitle('ホームから頼む'), kind: 'activity', options: { create: [{ startsAt: new Date('2037-01-11T13:00:00Z') }] } } }))
  await loginAsNewMember(page)
  await open(page)
  // 会話を画面より長くしておく
  await ask(page, '来週の練習のことで相談です。'.repeat(60))
  await expect(log(page)).toContainText('お手伝いします')
  await ask(page, '長く話して')
  await expect(log(page)).toContainText('長く話します。')
  await page.getByRole('button', { name: '中止' }).click()
  await expect(page.getByRole('button', { name: '再試行' })).toBeVisible()
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' }).click()
  await page.getByRole('button', { name: 'AIに頼む: まだ答えていない日程調整に答えたい', exact: true }).click()
  await page.waitForURL('/assistant')
  await expect(page.getByText('前の頼みが途中です。')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toHaveValue('まだ答えていない日程調整に答えたい')
  await expect(page.getByRole('button', { name: '再試行' })).toBeVisible()
})

/** AI からの質問1つ分 */
const question = (page: Page, name: RegExp) => page.getByRole('group', { name })

test('管理者の画面でも、例と入力欄が、開いてすぐ見える。日を聞かれている間は、写真の欄を出さない', async ({ page }) => {
  await loginAsAdminRole(page)
  await open(page)
  await expect(page.getByRole('list', { name: '例' })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toBeInViewport()
  await expect(page.getByText('写真を選ぶ', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '日程調整を作って', exact: true }).click()
  await expect(question(page, /候補の日は？/)).toBeInViewport({ ratio: 1 })
  // 質問から「答える」までが、1つの画面に入る
  await expect(page.getByRole('button', { name: '答える', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('写真を選ぶ', { exact: true })).toBeHidden()
})

test('例を押すと、そのまま頼む。AI の質問に、ボタンで答えて登録できる', async ({ page }) => {
  const title = uniqueTitle('質問に答えて作る')
  await loginAsNewMember(page)
  await open(page)
  const examples = page.getByRole('list', { name: '例' })
  // 例は入力欄の上に並ぶ。入力欄も、開いてすぐの画面に見える
  await expect(examples).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toBeInViewport({ ratio: 1 })
  // 管理者だけができる頼みは出ない
  await expect(examples.getByRole('button', { name: '活動報告を作って' })).toHaveCount(0)
  await examples.getByRole('button', { name: '日程調整を作って', exact: true }).click()
  await expect(log(page)).toContainText('あなた: 日程調整を作って')
  await expect(examples).toHaveCount(0)

  // 質問は見える所に出る。必須のものを答えるまで、送れない
  const days = question(page, /候補の日は？/)
  const answer = page.getByRole('button', { name: '答える', exact: true })
  await expect(days).toBeInViewport({ ratio: 1 })
  await expect(answer).toHaveAttribute('disabled', '')
  const day = days.getByRole('button', { name: /^\d+月\d+日/ })
  await day.first().click()
  await day.nth(1).click()
  await expect(day.first()).toHaveAttribute('aria-pressed', 'true')
  // 選択肢に無い日は、カレンダーから足す
  await days.getByLabel('ほかの日').fill('2037-05-09')
  await days.getByRole('button', { name: '足す' }).click()
  await expect(days.getByRole('button', { name: '2037年5月9日(土)' })).toHaveAttribute('aria-pressed', 'true')
  // 日付の欄の Enter は「足す」と同じ。まだ送らない
  await days.getByLabel('ほかの日').fill('2037-05-10')
  await days.getByLabel('ほかの日').press('Enter')
  await expect(days.getByRole('button', { name: '2037年5月10日(日)' })).toHaveAttribute('aria-pressed', 'true')
  // 「足す」を押し忘れた日も、答えに入る
  await days.getByLabel('ほかの日').fill('2037-05-16')
  await expect(answer).toHaveAttribute('disabled', '')
  const times = question(page, /何時から？/)
  await times.getByRole('button', { name: '10:00' }).click()
  await times.getByRole('button', { name: '13:00' }).click()
  await expect(times.getByRole('button', { name: '10:00' })).toHaveAttribute('aria-pressed', 'false')
  await expect(answer).toBeEnabled()

  // 読み込み直しても、質問と選んだものは残る
  await page.reload()
  await expect(day.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(days.getByRole('button', { name: '2037年5月9日(土)' })).toHaveAttribute('aria-pressed', 'true')
  await expect(times.getByRole('button', { name: '13:00' })).toHaveAttribute('aria-pressed', 'true')
  await expect(days.getByLabel('ほかの日')).toHaveValue('2037-05-16')
  await question(page, /場所は？/).getByRole('button', { name: 'なし' }).click()
  await page.getByRole('textbox', { name: 'ほかに伝えること' }).fill(`題名は「${title}」`)
  await answer.click()
  await expect(log(page)).toContainText('何時から: 13:00')
  await expect(confirmBox(page)).toContainText('2037年5月9日(土) 13:00')
  await expect(confirmBox(page)).toContainText('2037年5月10日(日) 13:00')
  await expect(confirmBox(page)).toContainText('2037年5月16日(土) 13:00')
  await expect(days).toHaveCount(0)
  await confirmBox(page).getByRole('button', { name: '実行する' }).click()
  await expect(log(page).getByRole('link', { name: new RegExp(title) })).toBeVisible()
})

test('選択肢に無い答えは、その質問の欄に書く。書くと選んだものが外れ、選ぶと書いたものが消える', async ({ page }) => {
  const title = uniqueTitle('欄に書いて作る')
  await loginAsNewMember(page)
  await open(page)
  await page.getByRole('button', { name: '日程調整を作って', exact: true }).click()
  const times = question(page, /何時から？/)
  const time = times.getByRole('textbox')
  const listed = times.getByRole('button', { name: '13:00' })
  await time.fill('20:00')
  await listed.click()
  await expect(time).toHaveValue('')
  await time.fill('18:30')
  await expect(listed).toHaveAttribute('aria-pressed', 'false')

  const days = question(page, /候補の日は？/)
  await days.getByRole('button', { name: /^\d+月\d+日/ }).first().click()
  // いくつも選べる質問では、選んだものも残る
  await days.getByRole('textbox', { name: /ほかの答えを書く/ }).fill('2037年5月9日(土)')
  await expect(days.getByRole('button', { name: /^\d+月\d+日/ }).first()).toHaveAttribute('aria-pressed', 'true')
  // 質問が続くときは、Enter では送らない
  await time.press('Enter')
  await page.reload()
  await expect(time).toHaveValue('18:30')

  // 任意の質問は、空のまま送れる
  await expect(question(page, /場所は？/)).toContainText('任意')
  await page.getByRole('textbox', { name: 'ほかに伝えること' }).fill(`題名は「${title}」`)
  await page.getByRole('button', { name: '答える', exact: true }).click()
  await expect(log(page)).toContainText('何時から: 18:30')
  await expect(log(page)).not.toContainText('場所は: ')
  await expect(confirmBox(page)).toContainText('2037年5月9日(土) 18:30')
  await page.getByRole('button', { name: '実行する' }).click()
  await expect(log(page).getByRole('link', { name: new RegExp(title) })).toBeVisible()
})

test('任意の質問だけなら、何も答えずに送れる。「中止」を押すつもりの指が「答える」「実行する」に当たっても、進まない', async ({ page }) => {
  const title = uniqueTitle('答えずに作る報告')
  await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, content: '', date: new Date('2026-11-08T19:00:00Z') } }))
  await loginAsAdminRole(page)
  await open(page)
  await pressOnceShown(page, '答える')
  await ask(page, `活動報告を作って「${title}」2026-11-08`)
  await pressed(page, '答える')
  await expect(question(page, /当日の様子は？/)).toBeVisible()
  // パソコンで、空の欄に焦点が残ったまま Enter を押しても送らない
  await page.getByRole('textbox', { name: 'ほかに伝えること' }).press('Enter')
  await pressOnceShown(page, '実行する')
  await page.getByRole('button', { name: '答える', exact: true }).click()
  await expect(log(page).getByText('当日の様子は: 未回答')).toHaveCount(1)
  await pressed(page, '実行する')
  await expect(confirmBox(page).getByRole('button', { name: '実行する' })).toBeEnabled()
  await expect(confirmBox(page)).toContainText(title)
})

test('例を続けて2回押した指が「中止」に当たっても、止まらない。欄に書いてあった文は、例と一緒に送る', async ({ page }) => {
  await loginAsNewMember(page)
  await open(page)
  await page.getByRole('textbox', { name: '頼みたいこと' }).fill('3月の土日で')
  await pressOnceShown(page, '中止')
  await page.getByRole('button', { name: '日程調整を作って', exact: true }).click()
  await expect(question(page, /候補の日は？/)).toBeVisible()
  await pressed(page, '中止')
  // 質問が届いたとき、書いた欄のキーボードは閉じている
  await expect(page.getByRole('textbox', { name: 'ほかに伝えること' })).not.toBeFocused()
  await expect(log(page)).toContainText('日程調整を作って\n3月の土日で')
  await expect(page.getByRole('textbox', { name: 'ほかに伝えること' })).toHaveValue('')
})

test('「頼む」を続けて2回押した指が「中止」に当たっても、止まらない。スマホでは、頼むとキーボードが閉じる', async ({ page }) => {
  await loginAsNewMember(page)
  await open(page)
  const box = page.getByRole('textbox', { name: '頼みたいこと' })
  await box.fill('ゆっくり話して')
  const stopped = page.getByRole('main').getByRole('alert')
  // iPhone は、ボタンを押しても欄から焦点が外れない。同じになるように、ボタンを介さずに送る
  await pressOnceShown(page, '中止')
  await box.evaluate((element: HTMLTextAreaElement) => element.form?.requestSubmit())
  await pressed(page, '中止')
  await expect(log(page)).toContainText('ゆっくり話します。')
  await expect(stopped).toHaveCount(0)
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
  expect(await box.evaluate((element) => element === document.activeElement)).toBe(!touch)
  await page.getByRole('button', { name: '中止' }).click()
  await expect(stopped).toContainText('中止しました')
})

test('写真を選んでいる間に、写真と関係のない質問が届いても、選んだ写真は消えない', async ({ page }) => {
  await loginAsAdminRole(page)
  await open(page)
  const opened = page.waitForEvent('filechooser')
  // もとの欄は隠してあるので、見えているボタンを押す
  await page.getByText('写真を選ぶ', { exact: true }).click()
  const chooser = await opened
  await page.getByRole('button', { name: '日程調整を作って', exact: true }).click()
  await expect(question(page, /候補の日は？/)).toBeVisible()
  await chooser.setFiles(fixture('photo.jpg'))
  await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
})

test('質問が出ている間にホームから頼むと、質問の答えにせず、新しい頼みとして送る', async ({ page }) => {
  await withDatabase((prisma) => prisma.poll.create({ data: { title: uniqueTitle('ホームから頼む'), kind: 'activity', options: { create: [{ startsAt: new Date('2037-01-11T13:00:00Z') }] } } }))
  await loginAsNewMember(page)
  await open(page)
  await page.getByRole('button', { name: '日程調整を作って', exact: true }).click()
  await question(page, /何時から？/).getByRole('button', { name: '13:00' }).click()
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' }).click()
  await page.getByRole('button', { name: 'AIに頼む: まだ答えていない日程調整に答えたい', exact: true }).click()
  await page.waitForURL('/assistant')
  await expect(log(page)).toContainText('あなた: まだ答えていない日程調整に答えたい')
  await expect(question(page, /何時から？/)).toHaveCount(0)
  await expect(log(page)).not.toContainText('13:00')
})

test('1つ選べば済む質問は、押したらそのまま答えになる。通信が切れたら、質問に戻って押し直せる', async ({ page }) => {
  const title = uniqueTitle('押すだけの出欠')
  await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, content: '', date: new Date('2037-02-07T13:00:00Z') } }))
  await loginAsNewMember(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'AIに頼む: まだ答えていない予定の出欠を答えたい' }).first().click()
  await page.waitForURL('/assistant')
  const attend = question(page, /参加・未定・不参加/)
  await expect(attend).toBeInViewport({ ratio: 1 })

  await page.route('**/api/assistant', (route) => route.abort('connectionreset'))
  await attend.getByRole('button', { name: '不参加' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'もう一度「答える」を押してください' })).toBeVisible()
  await expect(attend.getByRole('button', { name: '不参加' })).toHaveAttribute('aria-pressed', 'true')
  await page.unroute('**/api/assistant')
  // 欄に書いてあれば、押しただけでは送らない（書いたものが、押し間違いで消えたまま送られるため）
  const written = attend.getByRole('textbox')
  await written.fill('参加。20時から')
  await attend.getByRole('button', { name: '不参加' }).click()
  await expect(written).toHaveValue('')
  await expect(page.getByRole('button', { name: '答える', exact: true })).toBeEnabled()
  // 同じものをもう一度押しても、外れずに送られる
  await attend.getByRole('button', { name: '不参加' }).click()
  await expect(log(page)).toContainText('あなた: 不参加')
  await expect(log(page)).toContainText('終わりました。')
})

test('作る前に内容を見せる。「キャンセル」なら作らず、「実行する」なら作る', async ({ page }) => {
  await loginAsNewMember(page)
  await open(page)
  const title = uniqueTitle('AI の日程調整')

  await ask(page, `日程調整を作って「${title}」`)
  await expect(confirmBox(page)).toContainText(title)
  await expect(confirmBox(page)).toContainText('お知らせメールが届きます')
  await confirmBox(page).getByRole('button', { name: 'キャンセル' }).click()
  await expect(log(page)).toContainText('行っていません')
  await expect(confirmBox(page)).toBeHidden()

  await ask(page, `日程調整を作って「${title}」`)
  await expect(confirmBox(page)).toContainText(title)
  // 確認の途中でページを読み込み直しても、続きから進められる
  await page.reload()
  await confirmBox(page).getByRole('button', { name: '実行する' }).click()
  await expect(log(page)).toContainText('作りました。')
  await log(page).getByRole('link', { name: `日程調整「${title}」を作りました` }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()

  await page.goto('/polls')
  await expect(page.getByRole('main').getByRole('link', { name: title })).toHaveCount(1)
})

test('自分の出欠は、確認なしですぐに答えられる', async ({ page }) => {
  const title = uniqueTitle('すぐに答える練習')
  await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, content: '', date: new Date('2037-03-07T13:00:00Z') } }))
  await loginAsNewMember(page)
  await open(page)
  await ask(page, `出欠を参加にして「${title}」2037-03-07`)
  await expect(log(page)).toContainText('の出欠を「参加」にしました')
  await expect(confirmBox(page)).toBeHidden()
  await log(page).getByRole('link', { name: /の出欠を「参加」にしました/ }).click()
  await expect(page.getByRole('button', { name: '○ 参加' })).toHaveAttribute('aria-pressed', 'true')
})

test('返事の途中で止められる。エラーのあとも、新しい会話で始め直せる', async ({ page }) => {
  await loginAsNewMember(page)
  await open(page)
  await ask(page, 'ゆっくり話して')
  await expect(page.getByText('ゆっくり話します。').first()).toBeVisible()
  await page.getByRole('button', { name: '中止' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('中止しました')

  await page.getByRole('button', { name: '新しい会話' }).click()
  await expect(log(page)).toBeEmpty()
  // 最初の頼みから断られるのは、会話ではなく設定の問題。始め直しても直らないので、管理者に伝えてもらう
  await ask(page, '壊れて')
  await expect(page.getByRole('main').getByRole('alert')).toContainText('サイト管理者に連絡してください')

  await page.getByRole('button', { name: '新しい会話' }).click()
  await ask(page, 'こんにちは')
  await expect(log(page)).toContainText('お手伝いします')
  await ask(page, '壊れて')
  await expect(page.getByRole('main').getByRole('alert')).toContainText('「新しい会話」からやり直してください')
  await page.getByRole('button', { name: '新しい会話' }).click()
  await ask(page, 'こんにちは')
  await expect(log(page)).toContainText('お手伝いします')
})

test('別の人がログインしたら、前の人の会話は出ない', async ({ page }) => {
  await loginAsNewMember(page)
  await open(page)
  await ask(page, 'こんにちは、ひみつの相談です')
  await expect(log(page)).toContainText('お手伝いします')
  await logOut(page)
  await expect(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'AIに頼む' })).toHaveCount(0)

  await loginAsAdminRole(page)
  await open(page)
  await expect(log(page)).toBeEmpty()
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('ひみつ')
})

test('ログインしていない人は使えない', async ({ page }) => {
  await page.goto('/assistant')
  await page.waitForURL(/\/auth\/signin/)
  const response = await page.request.post('/api/assistant', { data: { history: [], request: { type: 'message', text: 'こんにちは' } } })
  expect(response.status()).toBe(401)
})

test('答えを待つ間にほかの画面へ移っても、続きが届く。戻るたびに、最後の答えが見える所から始まる', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 480 })
  await loginAsNewMember(page)
  await open(page)
  await ask(page, 'ゆっくり話して')
  await expect(page.getByText('ゆっくり話します。').first()).toBeVisible()
  const menu = page.getByRole('navigation', { name: 'メニュー' })
  await menu.getByRole('link', { name: '練習' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '練習' })).toBeVisible()
  await menu.getByRole('link', { name: 'AIに頼む' }).click()
  // 移った直後は「中止」がまだ出ていないので、答えの最後まで届いたことで待つ
  const reply = log(page).getByText('ゆっくり話します。')
  await expect(reply).toHaveText('ゆっくり話します。'.repeat(80), { timeout: 30_000 })
  await expect(page.getByRole('button', { name: '中止' })).toBeHidden()
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
  // 答えは画面より長い。サイトの中で移ったときは、Next が画面を先頭へ戻すので、そのあとで動かさないと、答えの終わりが下に隠れる
  const end = () => reply.evaluate((element) => element.getBoundingClientRect().bottom)
  expect((await reply.boundingBox())!.height).toBeGreaterThan(480)
  expect(await end()).toBeLessThan(480)

  await menu.getByRole('link', { name: 'ホーム' }).click()
  await expect(reply).toBeHidden()
  await menu.getByRole('link', { name: 'AIに頼む' }).click()
  await expect(reply).toBeVisible()
  await expect.poll(end).toBeLessThan(480)
})

test('答えを待つ間にほかの画面へ移り、届いてからブラウザの「戻る」で戻ると、答えの終わりが見える', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 480 })
  await loginAsNewMember(page)
  await open(page)
  const answered = page.waitForEvent('requestfinished', {
    predicate: (request) => request.method() === 'POST' && request.url().endsWith('/api/assistant'),
    timeout: 30_000,
  })
  await ask(page, 'ゆっくり話して')
  const reply = log(page).getByText('ゆっくり話します。')
  await expect(reply).toBeVisible()
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: '練習' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '練習' })).toBeVisible()
  await answered
  await page.goBack()
  await expect(reply).toHaveText('ゆっくり話します。'.repeat(80))
  // 画面は、答えの終わりへ動いたあと、次に描くときにも動くことがある
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  // 離れる前に見ていた位置のままだと、離れている間に増えた分が下に隠れる
  expect(await reply.evaluate((element) => element.getBoundingClientRect().bottom)).toBeLessThan(480)
})

test.describe('会話の中で写真と動画を選ぶ', () => {
  test('活動報告を、写真と動画を付けて公開するまで進められる。使わなかった写真は、保存先から消える', async ({ page }) => {
    // 動画の変換を含むため、ほかのテストより時間がかかる
    test.setTimeout(120_000)
    const { email } = await loginAsNewMember(page, 'admin')
    const title = uniqueTitle('AI の報告')
    await withDatabase(async (prisma) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })
      await prisma.activitySchedule.create({ data: { title, content: '', date: new Date('2026-11-07T19:00:00Z'), location: 'スタジオ梅田', userId: user.id } })
    })
    await open(page)
    await ask(page, `活動報告を作って「${title}」2026-11-07`)
    await expect(question(page, /当日の様子は？/)).toBeVisible()

    // 送り終わるのを待たずに「答える」を押せる。終わったら、そのまま送る
    const input = page.getByLabel('写真を選ぶ', { exact: true })
    await input.setInputFiles([fixture('photo.jpg'), fixture('photo.jpg')])
    await page.getByLabel('動画を選ぶ', { exact: true }).setInputFiles(fixture('clip.mp4'))
    await question(page, /当日の様子は？/).getByRole('textbox').fill('新曲を通しで合わせた。')
    await page.getByRole('button', { name: '答える', exact: true }).click()
    await expect(confirmBox(page)).toBeVisible({ timeout: 90_000 })
    // 書く画面と同じ見出しごとに出る。「当日の様子」は、枠の中を送らなくても読める
    await expect(confirmBox(page)).toContainText('日時2026年11月7日(土) 19:00場所スタジオ梅田当日の様子新曲を通しで合わせた。')
    await expect(confirmBox(page).getByText('新曲を通しで合わせた。', { exact: true })).toBeInViewport()
    // 入力欄より上に出るので、画面の外に出たままにしない
    await expect(confirmBox(page).getByText('この内容で実行しますか？')).toBeInViewport()
    await expect(confirmBox(page).getByRole('button', { name: '実行する' })).toBeInViewport()
    await expect(log(page)).toContainText('写真2枚・動画1本')
    await expect(confirmBox(page).getByRole('img')).toHaveCount(2)
    // 動画の変換と重なると、最初の1枚は出るまで5秒近くかかる
    await expect(confirmBox(page).getByRole('img', { name: '写真 1' })).toHaveJSProperty('complete', true, { timeout: 30_000 })
    // 確認の途中で読み込み直しても、写真は残る
    await page.reload()
    await expect(confirmBox(page).getByRole('img')).toHaveCount(2)
    await confirmBox(page).getByRole('button', { name: '実行する' }).click()
    await expect(log(page)).toContainText('を公開しました')

    // 選んだだけで使わなかった写真は、「新しい会話」で片付ける。報告に付けた写真は残る。番号は、AI の数え方と同じ通し番号
    await input.setInputFiles(fixture('photo.jpg'))
    await expect(page.getByRole('button', { name: '写真 3 を外す' })).toBeVisible({ timeout: 30_000 })
    const unusedUrl = await originalOf(page, page.getByRole('img', { name: '写真 3' }))
    expect((await page.request.get(unusedUrl)).status()).toBe(200)
    const report = await log(page).getByRole('link', { name: /を公開しました/ }).getAttribute('href')
    await page.getByRole('button', { name: '新しい会話' }).click()
    await expect(page.getByRole('button', { name: '写真 3 を外す' })).toHaveCount(0)
    await expect.poll(async () => (await page.request.get(unusedUrl)).status(), { timeout: 15_000 }).toBe(404)

    await page.goto(report!)
    await expect(page.getByRole('link', { name: '写真 2 を開く' })).toBeVisible()
    const kept = await page.getByRole('link', { name: '写真 1 を開く' }).getAttribute('href')
    expect((await page.request.get(kept!)).status()).toBe(200)
    await expect(page.getByRole('button', { name: '動画 1を再生する' })).toBeVisible()
  })

  test('答えは見える所に出る。写真を選んでも、画面は動かない', async ({ page }) => {
    await loginAsNewMember(page, 'admin')
    await open(page)
    const replies = log(page).getByText('お手伝いします')
    for (let count = 1; count <= 4; count++) {
      // 入力欄が画面の上のほうにあると、答えはその上に隠れやすい
      await page.getByRole('textbox', { name: '頼みたいこと' }).evaluate((box) => box.scrollIntoView({ block: 'start' }))
      await ask(page, 'こんにちは')
      await expect(replies).toHaveCount(count)
      await expect(page.getByRole('button', { name: '中止' })).toBeHidden()
      await expect(replies.last()).toBeInViewport({ ratio: 1 })
    }
    await page.getByRole('button', { name: '頼む', exact: true }).evaluate((button) => button.scrollIntoView({ block: 'start' }))
    await page.getByLabel('写真を選ぶ', { exact: true }).setInputFiles(fixture('photo.jpg'))
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: '頼む', exact: true })).toBeInViewport()
  })

  test('長い返事の途中でも、中止を押せる。上を読み返しても、次の頼みを書いても、画面を引き戻さない', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 480 })
    await loginAsNewMember(page, 'member')
    await open(page)
    await ask(page, '長く話して')
    const reply = log(page).getByText('長く話します。').last()
    const stop = page.getByRole('button', { name: '中止' })
    const box = page.getByRole('textbox', { name: '頼みたいこと' })
    const length = async () => (await reply.innerText()).length
    /** 続きが届くまで待つ */
    const more = async () => {
      const before = await length()
      await expect.poll(length).toBeGreaterThan(before + 30)
    }
    await expect.poll(async () => (await reply.boundingBox())?.height ?? 0, { timeout: 15_000 }).toBeGreaterThan(480)
    await expect(stop).toBeInViewport({ ratio: 1 })
    // 返事の終わりは、画面の下に貼り付いた「中止」の行に隠れない
    const lastLine = (await reply.boundingBox())!
    expect(lastLine.y + lastLine.height).toBeLessThan((await stop.boundingBox())!.y)

    await reply.evaluate((element) => element.scrollIntoView({ block: 'start' }))
    const reading = await page.evaluate(() => scrollY)
    await more()
    expect(Math.abs((await page.evaluate(() => scrollY)) - reading)).toBeLessThan(5)
    await expect(stop).toBeInViewport({ ratio: 1 })

    await box.evaluate((element) => element.scrollIntoView({ block: 'start' }))
    await more()
    // 欄の上端を画面の端に合わせるので、1画素に満たないはみ出しは許す
    await expect(box).toBeInViewport({ ratio: 0.99 })
    await stop.click()
    await expect(log(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
  })

  const length = async (page: Page) => (await log(page).innerText()).length
  /** 続きが何行か届くまで待つ */
  async function more(page: Page) {
    const before = await length(page)
    await expect.poll(() => length(page), { timeout: 15_000 }).toBeGreaterThan(before + 100)
  }
  /** 頼んで、返事が届く前に次を書き始める。戻り値で、止めていた返事を通す */
  async function askAndWrite(page: Page, text: string) {
    let answer = () => {}
    const written = new Promise<void>((resolve) => (answer = resolve))
    await page.route('**/api/assistant', async (route) => {
      await written
      await route.continue()
    })
    await ask(page, text)
    const box = page.getByRole('textbox', { name: '頼みたいこと' })
    await box.click()
    await box.pressSequentially('次は')
    return answer
  }

  test('AIが答えている間に次の頼みを書いていても、書いている欄は動かない', async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width: 390, height: 480 })
    await loginAsNewMember(page, 'member')
    await open(page)
    const box = page.getByRole('textbox', { name: '頼みたいこと' })
    const stop = page.getByRole('button', { name: '中止' })
    const top = async () => (await box.boundingBox())!.y

    // 返事が画面より長くなっても、返事が終わっても、同じ所にある
    const answer = await askAndWrite(page, 'ゆっくり話して')
    const place = await top()
    answer()
    await expect(log(page)).toContainText('ゆっくり話します。')
    await expect(stop).toBeHidden({ timeout: 20_000 })
    expect(await length(page)).toBeGreaterThan(700)
    expect(Math.abs((await top()) - place)).toBeLessThan(3)

    // 返事の終わりが画面の上に隠れていても、欄が見えていれば動かない
    await box.fill('')
    await (await askAndWrite(page, '長く話して'))()
    const reply = log(page).getByText('長く話します。').last()
    await expect(reply).toBeAttached()
    await box.evaluate((element) => element.scrollIntoView({ block: 'start' }))
    const upper = await top()
    expect(upper).toBeLessThan(40)
    await more(page)
    expect(Math.abs((await top()) - upper)).toBeLessThan(3)

    // 書きかけのまま上へ戻って読み返しているときは、読んでいる所を動かさない
    await expect.poll(async () => (await reply.boundingBox())!.height, { timeout: 15_000 }).toBeGreaterThan(500)
    await reply.evaluate((element) => element.scrollIntoView({ block: 'start' }))
    await expect(box).not.toBeInViewport()
    const reading = await page.evaluate(() => scrollY)
    await more(page)
    await expect(box).toBeFocused()
    expect(Math.abs((await page.evaluate(() => scrollY)) - reading)).toBeLessThan(5)

    await stop.click()
    await expect(log(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
  })

  test('iPhone でキーボードを出して次の頼みを書いていても、欄は上下に揺れない', async ({ page }) => {
    // シミュレータで測った、キーボードが出ているときの値。Safari は、部品の位置を見えている範囲の上端から、offsetTop を画面の枠の上端から測る
    await page.setViewportSize({ width: 402, height: 714 })
    await page.addInitScript(() => {
      const values = { height: () => 404, pageTop: () => scrollY, offsetTop: () => Math.min(310, scrollY) }
      for (const [name, get] of Object.entries(values)) Object.defineProperty(visualViewport, name, { get })
    })
    await loginAsNewMember(page, 'member')
    await open(page)
    const answer = await askAndWrite(page, '長く話して')
    const box = page.getByRole('textbox', { name: '頼みたいこと' })
    await box.evaluate((element) => scrollBy(0, element.getBoundingClientRect().top - 150))
    expect((await box.boundingBox())!.y).toBeLessThan(200)
    // 起点のずれが動くのは、枠の中で見えている範囲が下へ動ききる（310）まで
    expect(await page.evaluate(() => scrollY)).toBeLessThan(250)
    // 描くたびに測り、いちばん大きくずれた量を残す
    const seen = await box.evaluateHandle((element) => {
      const from = element.getBoundingClientRect().top
      const most = { moved: 0 }
      const look = () => {
        most.moved = Math.max(most.moved, Math.abs(element.getBoundingClientRect().top - from))
        requestAnimationFrame(look)
      }
      look()
      return most
    })
    answer()
    await more(page)
    await more(page)
    expect(await seen.evaluate(({ moved }) => moved)).toBeLessThan(3)
  })

  test('iPhone で画面いっぱいの長い頼みを送っても、続く答えが見える', async ({ page }) => {
    // Safari の visualViewport.pageTop は、画面を動かした直後だけ、動かす前の値のまま残る（シミュレータで約20ミリ秒）
    await page.setViewportSize({ width: 402, height: 714 })
    await page.addInitScript(() => {
      let old = 0
      const follow = () => {
        old = scrollY
        requestAnimationFrame(follow)
      }
      follow()
      Object.defineProperty(visualViewport, 'pageTop', { get: () => old })
    })
    await loginAsNewMember(page, 'member')
    await open(page)
    await ask(page, 'ゆっくり話して')
    const stop = page.getByRole('button', { name: '中止' })
    await expect(stop).toBeVisible()
    await expect(stop).toBeHidden({ timeout: 20_000 })
    await page.getByRole('textbox', { name: '頼みたいこと' }).fill(['ゆっくり話して', ...Array.from({ length: 21 }, (_, i) => `${i + 1}行目`)].join('\n'))
    // 頼んだ文が画面の上寄りに出て、少しだけ上へ動かせば全体が入る所
    const first = log(page).getByText('ゆっくり話します。')
    await first.evaluate((element) => scrollBy(0, element.getBoundingClientRect().bottom - 20))
    await page.getByRole('button', { name: '頼む', exact: true }).click()
    const reply = log(page).getByText('ゆっくり話します。').nth(1)
    await expect(reply).toBeAttached()
    await expect(stop).toBeHidden({ timeout: 20_000 })
    const { y, height } = (await reply.boundingBox())!
    expect(y + height).toBeLessThan(714)
  })

  test('返事が増えてボタンがずれていく途中でも、「中止」をゆっくり押せる', async ({ page }) => {
    await loginAsNewMember(page, 'member')
    await open(page)
    await ask(page, '長く話して')
    await expect(log(page)).toContainText('長く話します。')
    const stop = page.getByRole('button', { name: '中止' })
    const length = async () => (await log(page).innerText()).length

    // 押したままボタンの外へ動かして離すと、止まらない。止めていた返事の続きが、また出る
    await expect(stop).toBeEnabled()
    await stop.hover()
    await page.mouse.down()
    const held = await length()
    await page.mouse.move(5, 5)
    await page.mouse.up()
    await expect.poll(length).toBeGreaterThan(held)
    await expect(stop).toBeVisible()

    // 押してから離すまでの間に、返事が何行も増える
    await stop.click({ delay: 1500 })
    await expect(log(page).getByRole('alert')).toContainText('中止しました')
  })

  test('頼みが届かなかったときは、長い頼みでも、理由が見える所に出る', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 480 })
    await loginAsNewMember(page, 'member')
    await open(page)
    // 圏外で頼んだとき
    await page.route('**/api/assistant', (route) => route.abort())
    await ask(page, '来週の練習のことで相談です。'.repeat(60))
    await expect(log(page).getByRole('alert')).toContainText('もう一度「頼む」を押してください。')
    await expect(log(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
  })

  test('読み込み直すと、最後の返事が見える所に出る', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 480 })
    await loginAsNewMember(page, 'admin')
    await open(page)
    const replies = log(page).getByText('お手伝いします')
    for (let count = 1; count <= 4; count++) {
      await ask(page, 'こんにちは')
      await expect(replies).toHaveCount(count)
      await expect(page.getByRole('button', { name: '中止' })).toBeHidden()
    }
    await page.evaluate(() => scrollTo(0, 0))
    // 遅い回線では、写真を読み終えるのが、返事を見せたあとになる。ブラウザはそのときに元の位置へ戻そうとする
    await page.route(/_next\/(image|static\/media)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700))
      await route.continue()
    })
    await page.reload()
    await expect(replies).toHaveCount(4)
    await page.waitForTimeout(300)
    await expect(replies.last()).toBeInViewport({ ratio: 1 })

    // ほかの画面へ移ったら、元の動きに戻す
    await page.getByRole('navigation').getByRole('link', { name: '練習', exact: true }).first().click()
    await expect(page.getByRole('heading', { level: 1, name: '練習' })).toBeVisible()
    expect(await page.evaluate(() => history.scrollRestoration)).toBe('auto')
  })

  test('送れなかったものがあれば、頼まずに止まる。もう一度押すと、送れた分で頼む', async ({ page }) => {
    await loginAsNewMember(page, 'admin')
    await open(page)
    const input = page.getByLabel('写真を選ぶ', { exact: true })
    const broken = { name: '壊れた写真.heic', mimeType: 'image/heic', buffer: Buffer.from('not an image') }
    const stopped = page.getByText('まだ頼んでいません')
    await input.setInputFiles(broken)
    await expect(page.getByRole('main').getByRole('alert')).toContainText('この写真は読み込めませんでした')
    // 送り終えて失敗が見えているときも、文章だけで先へ進まない
    await ask(page, 'こんにちは')
    await expect(stopped).toBeVisible()
    await expect(log(page)).toBeEmpty()
    await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toHaveValue('こんにちは')
    // 外して選び直したものが、また失敗したら、もう一度知らせる
    await page.getByRole('listitem').filter({ hasText: broken.name }).getByRole('button', { name: '外す' }).click()
    await expect(stopped).toBeHidden()
    await input.setInputFiles([{ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: readFileSync(fixture('photo.jpg')) }, broken])
    await page.getByRole('button', { name: '頼む', exact: true }).click()
    await expect(stopped).toBeVisible({ timeout: 30_000 })
    await expect(log(page)).toBeEmpty()
    await page.getByRole('button', { name: '頼む', exact: true }).click()
    await expect(log(page)).toContainText('お手伝いします')
    await expect(log(page)).toContainText('写真1枚')
    await expect(page.getByText(broken.name)).toHaveCount(0)
  })

  test('写真の送信を待っている間に「新しい会話」を押したら、前の頼みは送られない', async ({ page }) => {
    await loginAsNewMember(page, 'admin')
    await open(page)
    await ask(page, 'こんにちは')
    await expect(log(page)).toContainText('お手伝いします')
    // 送信を止めておいて、待っている状態を作る
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/api/media/images', async (route) => {
      await held
      await route.continue().catch(() => {})
    })
    await page.getByLabel('写真を選ぶ', { exact: true }).setInputFiles(fixture('photo.jpg'))
    await ask(page, '前の会話の頼み')
    await expect(page.getByText('送信が終わったら送ります')).toBeVisible()
    await page.getByRole('button', { name: '新しい会話' }).click()
    await expect(page.getByRole('button', { name: '日程調整から予定を作って' })).toBeEnabled()
    release()
    await expect(page.getByText('送信が終わったら送ります')).toBeHidden()
    await ask(page, 'こんばんは')
    await expect(log(page)).toContainText('お手伝いします')
    await expect(log(page)).not.toContainText('前の会話の頼み')
  })

  for (const role of ['member', 'admin'] as const) {
    test(`自分のアイコンを変えられる（${role}）`, async ({ page }) => {
      await loginAsNewMember(page, role)
      await open(page)
      // メンバーが選べるのは、アイコンにする写真だけ
      const input = page.getByLabel('写真を選ぶ', { exact: true })
      const video = page.getByLabel('動画を選ぶ', { exact: true })
      // 1つの欄で両方は選ばせない（iPhone は、1つでも用意に失敗すると全部を取り消す）
      await expect(input).toHaveAttribute('accept', 'image/*')
      await expect(video).toHaveCount(role === 'admin' ? 1 : 0)
      if (role === 'admin') await expect(video).toHaveAttribute('accept', /^video\//)
      // 写真の欄に来た種類の分からないものは、動画として送らない。メンバーは、動画も断られる
      await input.setInputFiles({ name: '楽譜.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
      await expect(page.getByRole('main').getByRole('alert')).toContainText('この写真は読み込めませんでした')
      await page.getByRole('button', { name: '外す', exact: true }).click()
      if (role === 'member') {
        await input.setInputFiles(fixture('clip.mp4'))
        await expect(page.getByRole('main').getByRole('alert')).toContainText('ここで選べるのは写真だけです')
        await page.getByRole('button', { name: '外す', exact: true }).click()
      }
      await input.setInputFiles(fixture('photo.jpg'))
      await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })
      await ask(page, 'アイコンにして')
      await expect(confirmBox(page)).toContainText('自分のアイコンを変更する')
      await confirmBox(page).getByRole('button', { name: '実行する' }).click()
      await expect(log(page)).toContainText('アイコンを変更しました')
      // 片付けても、アイコンは残る
      await page.getByRole('button', { name: '新しい会話' }).click()
      // 実行のあと、画面は自分で読み直している。その途中に page.goto で移ると元の画面へ戻されることがあるので、リンクで移る
      await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'マイページ' }).click()
      await expect(page.getByRole('button', { name: '写真を削除' })).toBeVisible()
      const avatar = await originalOf(page, page.getByRole('main').locator('img').first())
      expect(avatar).toMatch(/\/avatars\/[^/]+_\d+\.jpg$/)
      expect((await page.request.get(avatar)).status()).toBe(200)
    })
  }
})

test('使用量が画面に出る。上限に達すると断られ、別のユーザーを作っても、同じ端末では続きから数える', async ({ page, context }) => {
  const usage = page.getByRole('region', { name: 'AI の使用量' })
  await loginAsNewMember(page)
  await open(page)
  await expect(usage).toContainText('5時間の上限0%')
  await expect(usage).toContainText('1週間の上限0%')
  await ask(page, 'こんにちは')
  await expect(log(page)).toContainText('お手伝いします')
  await expect(usage).toContainText(/5時間の上限1%・.*に戻る/)

  const device = (await context.cookies()).find(({ name }) => name === 'ai_device')
  expect(device).toMatchObject({ httpOnly: true, sameSite: 'Lax' })
  await withDatabase((prisma) => prisma.rateLimit.update({ where: { key: rateLimitKey('assistant-device-session', device!.value) }, data: { count: 100_000_000 } }))

  await logOut(page)
  await loginAsNewMember(page)
  await open(page)
  await expect(usage).toContainText('5時間の上限100%')
  await ask(page, '別のユーザーで頼む')
  await expect(page.getByText(/5時間の上限に達しました。.*に戻ります。/)).toBeInViewport({ ratio: 1 })
  // 書いた文は消えない
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toHaveValue('別のユーザーで頼む')
  await expect(log(page)).not.toContainText('別のユーザーで頼む')
})

test('開いたままの画面の使用量は、戻る時刻が来たら0%に変わる。書きかけの文は残る', async ({ page }) => {
  const usage = page.getByRole('region', { name: 'AI の使用量' })
  await page.clock.install()
  await loginAsNewMember(page)
  await open(page)
  await ask(page, 'こんにちは')
  await expect(usage).toContainText(/5時間の上限1%・.*に戻る/)
  await page.getByRole('textbox', { name: '頼みたいこと' }).fill('書きかけ')
  await page.clock.fastForward('05:01:00')
  await expect(usage).toContainText('5時間の上限0%')
  await expect(usage).toContainText(/1週間の上限1%・.*に戻る/)
  await page.clock.fastForward(7 * 24 * 60 * 60 * 1000)
  await expect(usage).toContainText('1週間の上限0%')
  await expect(page.getByRole('textbox', { name: '頼みたいこと' })).toHaveValue('書きかけ')
})

test('「中止」しても、そこまでに使った分は数える', async ({ page }) => {
  const user = await loginAsNewMember(page)
  await open(page)
  await ask(page, '長く話して')
  await expect(log(page)).toContainText('長く話します。')
  await page.getByRole('button', { name: '中止' }).click()
  await expect(page.getByText('中止しました。')).toBeVisible()
  // 先に数えておく分（0.5ドル以上）が、使った分に直る
  await expect(async () => {
    const used = await withDatabase(async (prisma) => {
      const { id } = await prisma.user.findUniqueOrThrow({ where: { email: user.email }, select: { id: true } })
      return prisma.rateLimit.findUniqueOrThrow({ where: { key: rateLimitKey('assistant-user-session', id) } })
    })
    expect(used.count).toBeGreaterThan(0)
    expect(used.count).toBeLessThan(200_000)
  }).toPass()
})
