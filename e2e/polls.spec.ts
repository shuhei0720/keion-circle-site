import { expect, type Locator, type Page } from '@playwright/test'
import { addDays, formatWallClock, instantToWallClock } from '@/lib/wallclock'
import { withDatabase } from './database'
import { askBox, booking, copiedText, escapeRegExp, holdScripts, loginAsAdminRole, loginAsNewMember, newPageAs, pressAndAgree, pressByKey, replaceClipboard, tapAt, uniqueTitle, waitReady } from './helpers'
import { test } from './test'
import { E2E_USERS } from './users'

/** 今日から days 日後の表記（`1月16日(土)`）。画面のカレンダーは今日から後ろしか押せないので、日付を決め打ちにしない */
const dayLabel = (days: number, style: 'shortDate' | 'date' | 'slash' = 'shortDate') => formatWallClock(addDays(instantToWallClock(new Date()), days), style)

/** カレンダーで日を押す。出ていない月なら、出るまで進める */
async function pressDay(page: Page, label: string): Promise<void> {
  const day = page.locator('.day-picker').getByRole('button', { name: label })
  for (let i = 0; i < 3 && (await day.count()) === 0; i++) await page.getByRole('button', { name: '次の月' }).click()
  await day.click()
}

const candidateRows = (page: Page) => page.locator('.candidates-list').getByRole('listitem')

/** これから押す日に付ける時間のボタン（いくつでも選べる） */
const timeButtons = (page: Page) => page.getByRole('group', { name: '時間', exact: true })

/** 開いた直後のページで、選んである時間を付けて、日を1つ押す。画面を動かすプログラムが届く前に押した分は消えるので、入るまで押す */
async function addDayOnceReady(page: Page, label: string, times = 1): Promise<void> {
  const before = await candidateRows(page).count()
  await expect(async () => {
    if ((await candidateRows(page).count()) === before) await pressDay(page, label)
    await expect(candidateRows(page)).toHaveCount(before + times, { timeout: 500 })
  }).toPass()
}

/** ログインせずに答えられるページの URL */
async function answerUrl(pollUrl: string): Promise<string> {
  const { shareKey } = await withDatabase((prisma) => prisma.poll.findUniqueOrThrow({ where: { id: pollUrl.split('/').at(-1) }, select: { shareKey: true } }))
  return new URL(`/answer/${shareKey}`, pollUrl).href
}

/** これから押す日に付ける時間を、手で1つ入れる。ボタンに出る時間は最近使ったもので変わるので、当てにしない */
async function setTime(page: Page, start: string, end = ''): Promise<void> {
  await page.getByRole('radiogroup', { name: '長さ' }).getByRole('radio', { name: 'ほか' }).check()
  await page.getByLabel('1つ目の時間の始まり').fill(start)
  await page.getByLabel('1つ目の時間の終わり').fill(end)
}

/** 候補の行の「変更」を開いて、時間を直す */
async function changeRow(row: Locator, start: string, end = ''): Promise<void> {
  await row.getByRole('button', { name: /を変更$/ }).click()
  await row.getByLabel(/の始まり$/).fill(start)
  await row.getByLabel(/の終わり$/).fill(end)
}

/** 日程調整を作って、その個別ページまで進む。候補は10日後と17日後の 19:00（終わりは無し） */
async function createPoll(page: Page, title: string): Promise<string> {
  await page.goto('/polls/new')
  await page.getByLabel('題名').fill(title)
  await setTime(page, '19:00')
  await pressDay(page, dayLabel(10))
  await pressDay(page, dayLabel(17))
  await expect(candidateRows(page)).toHaveCount(2)
  await page.getByLabel('場所', { exact: true }).fill('スタジオ梅田')
  await page.getByLabel('説明').fill('新曲を合わせます')
  await page.getByRole('button', { name: '作成する' }).click()
  await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  return page.url()
}

const MARK_NAME = { yes: '参加', maybe: '未定', no: '不参加' } as const
type Mark = keyof typeof MARK_NAME
/** 回答を保存するボタン（はじめて答えるときと、答え直すとき） */
const SAVE = /^(入力する|変更する)$/

/** 日程の表の、日程の行。いちばん下にあるコメントの行は入れない */
const dayRows = (page: Page) => page.locator('.board-table tbody tr').filter({ hasNot: page.getByRole('rowheader', { name: 'コメント' }) })

/** 日程の表で、その人の答え（日程の順） */
async function marksOf(page: Page, name: string): Promise<string[]> {
  const table = page.locator('.board-table')
  const names = await table.getByRole('columnheader').allTextContents()
  const rows = await dayRows(page).all()
  // 1つ目の列は日程の見出しなので、その分をずらす
  return Promise.all(rows.map((row) => row.getByRole('cell').nth(names.indexOf(name) - 1).innerText()))
}

/** 日程の表の、その人のコメント */
async function commentOf(page: Page, name: string): Promise<string> {
  const table = page.locator('.board-table')
  const names = await table.getByRole('columnheader').allTextContents()
  const cell = table.getByRole('row', { name: /^コメント/ }).getByRole('cell').nth(names.indexOf(name) - 1)
  // Safari は、表の枠の文の終わりに改行を付ける
  return (await cell.innerText()).trim()
}

/**
 * 日程の表の縦書きの名前とコメントのうち、隣の人の列に重なっているもの。Safari は、縦書きの幅を列に数えないことがある。
 * 箱の幅は CSS で決めているので、中の字を測る。行の幅はフォントによって字より広いので、行の真ん中から字の大きさの分だけを見る
 */
const overlapped = (page: Page) =>
  page.locator('.board-person > *, .board-comment').evaluateAll((items) =>
    items
      .filter((item) => {
        const text = document.createRange()
        text.selectNodeContents(item)
        const half = parseFloat(getComputedStyle(item).fontSize) / 2
        const middles = [...text.getClientRects()].map((line) => (line.left + line.right) / 2)
        // 字が見えていないものも、収まっていないとみなす
        if (middles.length === 0) return true
        const cell = item.closest('th, td')!.getBoundingClientRect()
        return Math.min(...middles) - half < cell.left - 1 || Math.max(...middles) + half > cell.right + 1
      })
      .map((item) => item.textContent),
  )

/** 来年の、決まった日。日程の表の列の幅は、日付のけた数で変わるので、幅を見るテストでは日付を決めておく */
const nextYear = (monthDay: string) => `${instantToWallClock(new Date()).getUTCFullYear() + 1}-${monthDay}`

/** 候補ごとに ○△× を選んで回答する。marks は候補の並び順 */
async function answer(page: Page, pollUrl: string, marks: Mark[], comment = ''): Promise<void> {
  await page.goto(pollUrl)
  const groups = page.getByRole('radiogroup')
  await expect(groups).toHaveCount(marks.length)
  for (const [index, mark] of marks.entries()) {
    await groups.nth(index).getByRole('radio', { name: MARK_NAME[mark], exact: true }).check()
  }
  if (comment) await page.getByLabel('コメント').fill(comment)
  await page.getByRole('button', { name: SAVE }).click()
  await expect(page.getByRole('status').filter({ hasText: '回答を保存しました' })).toBeVisible()
}

test.describe('日程調整', () => {
  test('メンバーが作成 → みんなが回答 → 作成者が確定すると、予定と出欠が自動でできる', async ({ page, browser }) => {
    // 4人分のログインと操作を通すので、CI の iPhone のブラウザでは60秒を超えることがある
    test.setTimeout(120_000)
    const title = uniqueTitle('日程調整')
    const author = await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)

    // 作成者: 1つ目 ×、2つ目 ○
    await answer(page, pollUrl, ['no', 'yes'])
    // 別のメンバー: 1つ目 ○、2つ目 △
    const other = await newPageAs(browser, 'member2')
    await answer(other, pollUrl, ['yes', 'maybe'], '20時から参加します')
    // 管理者: 2つ目だけ ×
    const admin = await newPageAs(browser, 'admin')
    await answer(admin, pollUrl, ['yes', 'no'])

    // 全員の回答が集計されている
    await page.goto(pollUrl)
    await expect(page.getByText('回答者 3名')).toBeVisible()
    const totals = dayRows(page)
    await expect(totals.nth(0)).toContainText('最多')
    await expect(totals.nth(0).locator('td.board-count')).toHaveText(['2', '0', '1'])
    await expect(totals.nth(1).locator('td.board-count')).toHaveText(['1', '1', '1'])
    await expect.poll(() => commentOf(page, E2E_USERS.member2.name)).toBe('20時から参加します')
    await expect(page.getByText(/未回答（\d+名）/)).toBeVisible()

    // 作成者が、2つ目の候補で確定する
    await page.getByRole('link', { name: '日程を決める' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '日程を決める' })).toBeVisible()
    await page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(17))} 19:00`) }).check()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    // 画面を動かすプログラムが届く前に押しても、返事が来る（開いたあとに更新されたので、断られる）
    const slow = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
    const early = await slow.newPage()
    await early.goto(page.url())
    await withDatabase((prisma) => prisma.poll.update({ where: { id: pollUrl.split('/').at(-1) }, data: { updatedAt: new Date() } }))
    await booking(early).getByRole('radio', { name: '済み' }).check()
    // 決める前に確かめる。画面の準備の前は、選んだ日を読めていないので、日付を出さずに聞く
    await early.getByRole('button', { name: 'この日程に決める' }).click()
    await expect(askBox(early)).toContainText('この日程に決めますか？')
    await askBox(early).getByRole('button', { name: '決める' }).click()
    await expect(early.getByRole('alert').filter({ hasText: '更新されました' })).toBeVisible()
    await slow.close()

    await page.reload()
    await page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(17))} 19:00`) }).check()
    await booking(page).getByRole('radio', { name: '済み' }).check()
    // 選んだ日時で聞く。やめれば、決まらない
    const decide = page.getByRole('button', { name: 'この日程に決める' })
    await decide.click()
    await expect(askBox(page)).toContainText(`${dayLabel(17)} 19:00`)
    await expect(askBox(page)).toContainText('メンバーにお知らせメールが届きます')
    await pressByKey(askBox(page).getByRole('button', { name: 'キャンセル' }))
    await expect(askBox(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/decide$/)
    await pressAndAgree(decide)

    // 予定ができ、回答が出欠として入っている
    await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByText(`${dayLabel(17, 'date')} 19:00`).first()).toBeVisible()
    const attendance = page.locator('table').filter({ hasText: '未回答' })
    await expect(attendance.getByRole('row').filter({ hasText: '○ 参加' })).toContainText(author.name)
    await expect(attendance.getByRole('row').filter({ hasText: '△ 未定' })).toContainText(E2E_USERS.member2.name)
    await expect(attendance.getByRole('row').filter({ hasText: '× 不参加' })).toContainText(E2E_USERS.admin.name)
    const scheduleUrl = page.url()

    // 日程調整は「決定」になり、回答の欄は出ない
    await page.goto(pollUrl)
    await expect(page.getByText(`${dayLabel(17, 'date')} 19:00 に決定`)).toBeVisible()
    await expect(page.getByRole('button', { name: SAVE })).toHaveCount(0)
    await page.getByRole('link', { name: '予定を見る »' }).click()
    await expect(page).toHaveURL(scheduleUrl)

    // 一覧では「終わったもの」に入る
    await page.goto('/polls')
    await expect(page.getByRole('heading', { name: /^終了/ })).toBeVisible()
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: title })).toContainText('決定')

    await other.context().close()
    await admin.context().close()
  })

  test('作った人でも管理者でもないメンバーには、確定・編集・中止の操作が出ない', async ({ page, browser }) => {
    const title = uniqueTitle('権限の確認')
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)
    await expect(page.getByRole('link', { name: '編集', exact: true })).toBeVisible()

    const other = await newPageAs(browser, 'member2')
    await other.goto(pollUrl)
    await expect(other.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(other.getByRole('link', { name: '日程を決める' })).toHaveCount(0)
    await expect(other.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)
    await expect(other.getByRole('button', { name: '中止する' })).toHaveCount(0)
    // 確定・編集のページを直接開いても、日程調整のページへ戻される
    for (const path of ['decide', 'edit']) {
      await other.goto(`${pollUrl}/${path}`)
      await expect(other).toHaveURL(pollUrl)
      await expect(other.getByRole('heading', { level: 1, name: title })).toBeVisible()
    }

    // 管理者には、ほかの人が作った日程調整でも操作が出る
    const admin = await newPageAs(browser, 'admin')
    await admin.goto(pollUrl)
    await expect(admin.getByRole('link', { name: '日程を決める' })).toBeVisible()

    await other.context().close()
    await admin.context().close()
  })

  test('答え直すと回答が置き換わり、取り消すと未回答に戻る', async ({ page }) => {
    const title = uniqueTitle('答え直し')
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)
    await answer(page, pollUrl, ['yes', 'yes'])
    await expect(page.getByRole('heading', { name: '出欠を変更する' })).toBeVisible()
    await answer(page, pollUrl, ['no', 'maybe'])

    await page.reload()
    const groups = page.getByRole('radiogroup')
    await expect(groups.nth(0).getByRole('radio', { name: '不参加', exact: true })).toBeChecked()
    await expect(groups.nth(1).getByRole('radio', { name: '未定', exact: true })).toBeChecked()
    await pressAndAgree(page.getByRole('button', { name: '回答を取り消す' }))
    await expect(page.getByRole('heading', { name: '出欠を入力する' })).toBeVisible()

    // 保存してすぐ取り消しても、「保存しました」は残らない
    await answer(page, pollUrl, ['yes', 'yes'])
    await pressAndAgree(page.getByRole('button', { name: '回答を取り消す' }))
    await expect(page.getByRole('heading', { name: '出欠を入力する' })).toBeVisible()
    await expect(page.getByText('回答を保存しました')).toHaveCount(0)
  })

  test('確認の窓を続けて2回押しても、2回目は、入れ替わって出た別のボタンを押したことにならない', async ({ page }) => {
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, uniqueTitle('続けて2回'))
    await answer(page, pollUrl, ['yes', 'yes'])
    await expect(page.getByRole('heading', { name: '出欠を変更する' })).toBeVisible()
    const open = page.getByRole('button', { name: '回答を取り消す' })
    const [yes, no] = ['取り消す', '取り消さない'].map((name) => askBox(page).getByRole('button', { name, exact: true }))
    // 窓の後ろにある送信ボタン。取り消したあとは「入力する」に変わる
    const behind = page.getByRole('button', { name: /^(変更する|入力する)$/ })
    await waitReady(open)
    const start = await page.evaluate(() => performance.now())

    // 開いた指の2回目が、窓の中のボタンに当たっても、進みも閉じもしない
    await tapAt(open, start)
    expect(await tapAt(yes, start + 200)).toBe(false)
    expect(await tapAt(no, start + 400)).toBe(false)
    await expect(askBox(page)).toBeVisible()
    // 「取り消さない」の2回目が、後ろのボタンに当たっても、送らない
    expect(await tapAt(no, start + 20_000)).toBe(true)
    await expect(askBox(page)).toBeHidden()
    expect(await tapAt(behind, start + 20_300)).toBe(false)
    expect(await tapAt(open, start + 20_600)).toBe(false)
    // 「取り消す」の2回目が、後ろのボタンに当たっても、取り消した回答をまた保存しない
    await tapAt(open, start + 40_000)
    expect(await tapAt(yes, start + 60_000)).toBe(true)
    expect(await tapAt(behind, start + 60_300)).toBe(false)
    await expect(page.getByRole('heading', { name: '出欠を入力する' })).toBeVisible()
  })

  test('中止すると回答できなくなり、再開するとまた答えられる。削除もできる（画面のエラーも出ない）', async ({ page }) => {
    const title = uniqueTitle('中止と再開')
    const errors: string[] = []
    page.on('pageerror', ({ message }) => {
      // iPhone の Safari は、ページを移って途中でやめたリンクの先読みも、エラーとして知らせる
      if (!/_rsc=.* due to access control checks/.test(message)) errors.push(message)
    })
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)

    await pressAndAgree(page.getByRole('button', { name: '中止する' }))
    await expect(page.getByRole('button', { name: '受付を再開する' })).toBeVisible()
    await expect(page.getByRole('button', { name: SAVE })).toHaveCount(0)

    await page.getByRole('button', { name: '受付を再開する' }).click()
    await expect(page.getByRole('button', { name: '入力する', exact: true })).toBeVisible()

    await pressAndAgree(page.getByRole('button', { name: 'この日程調整を削除' }))
    await page.waitForURL('/polls')
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
    // 答えの表が外れたあとに、幅を測り直して落ちない
    expect(errors).toEqual([])
    const response = await page.goto(pollUrl)
    expect(response?.status()).toBe(404)
  })

  test('前に使った場所の地図が入る。入力エラーのあとも残り、場所を打ち直すと消える。日程を決める画面でも選べる', async ({ page }) => {
    const [place, map] = [uniqueTitle('地図のスタジオ'), 'https://maps.app.goo.gl/e2epoll']
    const nextRoom = `${place} B室`
    await withDatabase((prisma) => prisma.activitySchedule.createMany({ data: [place, nextRoom].map((location) => ({ title: uniqueTitle('もとの場所'), content: '', location, locationUrl: map })) }))
    await loginAsAdminRole(page)
    const pick = (name = place) => page.getByRole('group', { name: '前に使った場所' }).getByRole('button', { name, exact: true }).click()
    const link = (name: string) => page.getByRole('main').getByRole('link', { name, exact: true })

    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('場所のある日程調整'))
    await pick()
    await page.getByRole('button', { name: '作成する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '候補の日時を1つ以上入力してください' })).toBeVisible()
    await setTime(page, '19:00')
    await pressDay(page, dayLabel(10))
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    const url = page.url()
    await expect(link(place)).toHaveAttribute('href', map)

    // 地図の URL が同じ、別の部屋。終わりに空白が入っても、同じ場所とみなす
    await page.goto(`${url}/edit`)
    await pick(nextRoom)
    await page.getByLabel('場所', { exact: true }).fill(`${nextRoom} `)
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(url)
    await expect(link(nextRoom)).toHaveAttribute('href', map)

    await page.goto(`${url}/edit`)
    await page.getByLabel('場所', { exact: true }).fill('別のスタジオ')
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(url)
    await expect(link('別のスタジオ')).toHaveAttribute('href', /google\.com\/maps/)

    await page.goto(`${url}/decide`)
    await pick()
    await booking(page).getByRole('radio', { name: '済み' }).check()
    await pressAndAgree(page.getByRole('button', { name: 'この日程に決める' }))
    await page.waitForURL(/\/activity-schedules\//)
    await expect(page.getByRole('main').getByRole('link', { name: /地図/ }).first()).toHaveAttribute('href', map)
  })

  test('候補が空のままでは作れない。書いた題名や説明は消えず、候補を足せばそのまま作れる', async ({ page }) => {
    const title = uniqueTitle('候補なし')
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(title)
    await page.getByLabel('場所', { exact: true }).fill('スタジオ梅田')
    await page.getByLabel('説明').fill('候補を入れ忘れたときの説明')
    await page.getByRole('button', { name: '作成する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '候補の日時を1つ以上入力してください' })).toBeVisible()
    await expect(page).toHaveURL('/polls/new')
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(page.getByLabel('場所', { exact: true })).toHaveValue('スタジオ梅田')
    await expect(page.getByLabel('説明')).toHaveValue('候補を入れ忘れたときの説明')

    await setTime(page, '19:00')
    await pressDay(page, dayLabel(10))
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByText('候補を入れ忘れたときの説明')).toBeVisible()
  })

  test('遅い回線で、画面の準備が終わる前に選んだ時間も、全部残る', async ({ page }) => {
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, uniqueTitle('遅い回線'))
    // 候補を4時間にして、長さと「何時から何時」のボタンが決まった形で開くようにする
    await withDatabase(async (prisma) => {
      const options = await prisma.pollOption.findMany({ where: { pollId: pollUrl.split('/').at(-1) } })
      for (const { id, startsAt } of options) await prisma.pollOption.update({ where: { id }, data: { endsAt: new Date(startsAt.getTime() + 4 * 60 * 60 * 1000) } })
    })
    const button = page.getByRole('button', { name: '更新する' })
    const pressEarly = async (then: () => Promise<void>) => {
      const release = await holdScripts(page)
      await page.goto(`${pollUrl}/edit`, { waitUntil: 'commit' })
      for (const time of ['11:00〜15:00', '19:00〜23:00']) await timeButtons(page).getByRole('checkbox', { name: time }).check()
      await then()
      await release(button)
      await page.unroute('**/_next/static/**/*.js*')
    }

    await pressEarly(async () => {})
    await addDayOnceReady(page, dayLabel(12), 2)
    await expect(candidateRows(page).nth(1)).toContainText(`${dayLabel(12)} 11:00〜15:00`)
    await expect(candidateRows(page).nth(2)).toContainText(`${dayLabel(12)} 19:00〜23:00`)

    // 入力の続きが出ないように、やめてから開き直す
    await pressAndAgree(page.getByRole('link', { name: 'キャンセル' }))
    await page.waitForURL(pollUrl)

    // 時間と長さの両方を選んでも、どちらも残る。選んだ始まりが入る、2時間の区切りになる
    const length = page.getByRole('radiogroup', { name: '長さ' }).getByRole('radio', { name: '2時間' })
    await pressEarly(() => length.check())
    await addDayOnceReady(page, dayLabel(12), 2)
    await expect(length).toBeChecked()
    for (const [index, start] of [11, 19].entries()) {
      const [from, to] = (await candidateRows(page).nth(index + 1).locator('strong').innerText()).split('〜').map((time) => Number(time.split(':')[0]) + Number(time.split(':')[1]) / 60)
      expect(to - from).toBe(2)
      expect(Math.abs(from - start)).toBeLessThan(2)
    }
  })

  test('遅い回線で、画面の準備が終わる前に書き足した説明も失わない', async ({ page }) => {
    await loginAsNewMember(page)
    const title = uniqueTitle('説明を書き足す')
    const pollUrl = await createPoll(page, title)
    await page.goto(`${pollUrl}/edit`)
    await page.getByLabel('説明').fill('持ち物: 楽譜')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page).toHaveURL(pollUrl)

    const release = await holdScripts(page)
    await page.goto(`${pollUrl}/edit`, { waitUntil: 'commit' })
    const description = page.getByLabel('説明')
    await description.fill('持ち物: 楽譜と弦')
    await release(description)
    // 日を押して候補が増えたら、準備は終わっている
    await timeButtons(page).getByRole('checkbox').first().check()
    await addDayOnceReady(page, dayLabel(12))
    await expect(description).toHaveValue('持ち物: 楽譜と弦')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page).toHaveURL(pollUrl)
    await expect(page.getByText('持ち物: 楽譜と弦')).toBeVisible()
  })

  test('遅い回線で、画面の準備が終わる前に場所を打ち直しても、前の場所の地図が残らない', async ({ page }) => {
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, uniqueTitle('場所を打ち直す'))
    await withDatabase((prisma) => prisma.poll.update({ where: { id: pollUrl.split('/').at(-1) }, data: { location: '前のスタジオ', locationUrl: 'https://maps.app.goo.gl/e2eearly' } }))
    const release = await holdScripts(page)
    await page.goto(`${pollUrl}/edit`, { waitUntil: 'commit' })
    await page.getByLabel('場所', { exact: true }).fill('次のスタジオ')
    const button = page.getByRole('button', { name: '更新する' })
    await release(button)
    await button.click()
    await expect(page).toHaveURL(pollUrl)
    await expect(page.getByRole('main').getByRole('link', { name: '次のスタジオ', exact: true })).toHaveAttribute('href', /google\.com\/maps/)
  })

  test('候補を外したまま別のページへ行き、「戻る」で帰っても、時刻が別の日に付かない', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('戻る'))
    const rows = candidateRows(page)
    for (const [index, value] of ['13:00', '18:00', '20:00'].entries()) {
      await setTime(page, value, '21:00')
      await pressDay(page, dayLabel(10 + index))
    }
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await page.goto(`${page.url()}/edit`)
    const times = () => rows.locator('strong').allInnerTexts()
    const saved = ['13:00〜21:00', '18:00〜21:00', '20:00〜21:00']
    expect(await times()).toEqual(saved)

    await timeButtons(page).getByRole('checkbox').first().check()
    await rows.first().getByRole('button', { name: /を外す$/ }).click()
    await expect(rows).toHaveCount(2)
    // サイトの中の移動ではなく、全部を読み込み直す移動
    await page.goto('/privacy')
    await page.goBack()
    // 外したところから続く。残した候補の時刻は、変わらない
    await expect(page.getByRole('status').filter({ hasText: '入力の続きです。' })).toBeVisible()
    expect(await times()).toEqual(saved.slice(1))
    await expect(timeButtons(page).getByRole('checkbox', { checked: true })).toHaveCount(1)
    // 元に戻すと、外した候補も戻り、これから押す日の時間は選んでいない形になる
    await pressAndAgree(page.getByRole('button', { name: '元に戻す' }))
    await expect(rows).toHaveCount(3)
    await expect(timeButtons(page).getByRole('checkbox', { checked: true })).toHaveCount(0)
    await expect(page.getByText('先に時間を選んでください')).toBeVisible()
    // 画面の準備が終わったあとも、保存した時間のまま
    await timeButtons(page).getByRole('checkbox').last().check()
    await addDayOnceReady(page, dayLabel(14))
    expect((await times()).slice(0, 3)).toEqual(saved)
  })

  test('時間をいくつでも選んで日を押すと、全部が候補に入る。「ほかの時間」も一緒に選べる', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('時間を複数選ぶ'))
    const rows = candidateRows(page)
    const times = () => rows.locator('strong').allInnerTexts()
    const day = (days: number) => page.locator('.day-picker').getByRole('button', { name: dayLabel(days) })
    const lengths = page.getByRole('radiogroup', { name: '長さ' })
    await lengths.getByRole('radio', { name: '3時間' }).check()
    const buttons = timeButtons(page).getByRole('checkbox')
    const names = await timeButtons(page).locator('label').allInnerTexts()

    // はじめは何も選んでいない。「ほか」をのぞいて戻っても同じ。1つ選ぶまで、日は押せない
    await lengths.getByRole('radio', { name: 'ほか' }).check()
    await expect(page.getByLabel('1つ目の時間の始まり')).toBeVisible()
    await lengths.getByRole('radio', { name: '3時間' }).check()
    await expect(timeButtons(page).getByRole('checkbox', { checked: true })).toHaveCount(0)
    await expect(page.getByText('先に時間を選んでください')).toBeVisible()
    await expect(page.getByRole('button', { name: '土曜日をまとめて選ぶ' })).toBeDisabled()
    await buttons.nth(0).check()
    await expect(page.getByText('先に時間を選んでください')).toHaveCount(0)
    await buttons.nth(1).check()

    // 「ほかの時間」は、押すたびに1行増える。終わりは長さから決まる
    const add = page.getByRole('button', { name: '＋ ほかの時間' })
    await add.click()
    await page.getByLabel('1つ目の時間の始まり').fill('06:30')
    await add.click()
    await page.getByLabel('2つ目の時間の始まり').fill('07:15')
    await expect(page.locator('.candidates .time-range').nth(1)).toContainText('7:15〜10:15')
    await pressDay(page, dayLabel(17))
    const all = ['6:30〜9:30', '7:15〜10:15', names[0], names[1]]
    expect(await times()).toEqual(all)
    await expect(day(17)).toHaveAttribute('aria-pressed', 'true')

    // 時間を減らしてから押した日には、残した時間だけが入る。先に押した日は変わらない
    await page.getByRole('button', { name: '2つ目の時間を外す' }).click()
    await buttons.nth(1).uncheck()
    await pressDay(page, dayLabel(18))
    expect(await times()).toEqual([...all, '6:30〜9:30', names[0]])

    // 時間を足すと、一部しか入っていない日になる。押すと、足りない時間だけが入る
    await buttons.nth(1).check()
    await expect(day(18)).toHaveAttribute('aria-pressed', 'false')
    await expect(day(18)).toHaveAccessibleName(new RegExp(`6:30〜9:30、${names[0]} が入っています`))
    await pressDay(page, dayLabel(18))
    expect(await times()).toEqual([...all, '6:30〜9:30', names[0], names[1]])
    // もう一度押すと、選んでいる時間だけが、まとめて外れる
    await pressDay(page, dayLabel(17))
    expect(await times()).toEqual(['7:15〜10:15', '6:30〜9:30', names[0], names[1]])

    // 時刻を空にすると、日は押せない
    await page.getByLabel('1つ目の時間の始まり').fill('')
    await expect(page.getByText('始まりの時刻を入れてください')).toBeVisible()
    await expect(day(17)).toBeDisabled()
    await page.getByRole('button', { name: '1つ目の時間を外す' }).click()
    await expect(day(17)).toBeEnabled()

    // 「ほか」にすると、選んでいる時間が、始まりと終わりを直せる行になる
    await lengths.getByRole('radio', { name: 'ほか' }).check()
    await expect(page.getByLabel(/^\dつ目の時間の始まり$/)).toHaveCount(2)
    await setTime(page, '05:00', '11:30')
    await page.getByLabel('2つ目の時間の始まり').fill('05:00')
    await page.getByLabel('2つ目の時間の終わり').fill('')
    await expect(page.getByText('同じ時刻から始まる時間が、もう1つあります')).toHaveCount(2)
    await page.getByLabel('2つ目の時間の始まり').fill('20:00')
    await pressDay(page, dayLabel(19))
    expect((await times()).slice(-2)).toEqual(['5:00〜11:30', '20:00'])
    // 3時間の候補は残さない（最近使った時間として、ほかの試しのボタンの区切りが変わる）
    for (let left = 5; left >= 2; left--) {
      await rows.first().getByRole('button', { name: /を外す$/ }).click()
      await expect(rows).toHaveCount(left)
    }
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('radiogroup')).toHaveCount(2)
  })

  test('カレンダーで候補を次々に足せる。時間は日ごとに変えられ、1つずつ直せる', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('候補を選ぶ'))
    const rows = candidateRows(page)
    const row = (days: number, time: string) => rows.filter({ hasText: `${dayLabel(days)} ${time}` })

    // 時間を変えてから押した日には、変えたあとの時間が付く。先に押した日は変わらない。並びは日付の順
    const lengths = page.getByRole('radiogroup', { name: '長さ' })
    await lengths.getByRole('radio', { name: '3時間' }).check()
    await page.getByRole('button', { name: '＋ ほかの時間' }).click()
    await page.getByLabel('1つ目の時間の始まり').fill('18:20')
    await expect(page.locator('.candidates .time-range')).toContainText('18:20〜21:20')
    await pressDay(page, dayLabel(17))
    // 長さを変えても、手で入れた始まりはそのまま
    await lengths.getByRole('radio', { name: '4時間' }).check()
    await expect(page.locator('.candidates .time-range')).toContainText('18:20〜22:20')
    // ボタンの時間は、選んだ長さで1日を区切ったもの。前の終わりが、次の始まりになる
    for (const length of ['2時間', '3時間', '5時間']) {
      await lengths.getByRole('radio', { name: length }).check()
      const shown = (await timeButtons(page).locator('label').allInnerTexts()).map((text) => text.split('〜'))
      expect(shown.length).toBeGreaterThan(1)
      expect(shown.slice(1).map(([start]) => start)).toEqual(shown.slice(0, -1).map(([, end]) => end))
    }
    await setTime(page, '13:00', '17:00')
    await pressDay(page, dayLabel(18))
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText(`${dayLabel(17)} 18:20〜21:20`)
    await expect(rows.nth(1)).toContainText(`${dayLabel(18)} 13:00〜17:00`)

    // 時間を変えてから同じ日を押すと、2つ目が入る。もう一度押すと、いまの時間の分だけ外れる
    await pressDay(page, dayLabel(17))
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText('13:00〜17:00')
    await pressDay(page, dayLabel(17))
    await expect(row(17, '13:00〜17:00')).toHaveCount(0)
    await expect(row(17, '18:20〜21:20')).toHaveCount(1)
    await pressDay(page, dayLabel(17))
    await expect(rows).toHaveCount(3)

    // 1つだけ直す。終わりが早い時刻なら、翌日まで
    await changeRow(row(18, ''), '22:00', '01:00')
    await expect(row(18, '22:00〜翌1:00')).toHaveCount(1)
    // 終わりが始まりより前になる時刻は、その場で分かる
    await row(18, '').getByLabel(/の終わり$/).fill('20:00')
    await expect(row(18, '').getByText('終わりが、始まりより前の時刻になっています')).toBeVisible()
    await row(18, '').getByLabel(/の終わり$/).fill('01:00')

    // 同じ始まりが2つになると、もう片方の欄も開く。そちらを直しても、直している途中では閉じない
    await changeRow(rows.nth(1), '13:00', '17:00')
    await rows.nth(0).getByLabel(/の始まり$/).fill('15:30')
    await expect(rows.getByText('同じ時刻から始まる候補')).toHaveCount(0)
    await expect(rows.nth(0).getByLabel(/の始まり$/)).toHaveValue('15:30')

    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    const group = (days: number, time: string) => page.getByRole('radiogroup', { name: `${dayLabel(days, 'slash').split(' ')[0]} ${time} の都合` })
    await expect(page.getByRole('radiogroup')).toHaveCount(3)
    await expect(group(17, '13:00〜17:00')).toBeVisible()
    await expect(group(17, '15:30〜17:00')).toBeVisible()
    await expect(group(18, '22:00〜翌1:00')).toBeVisible()
  })

  test('「何時から何時」と懇親会のありなしが、答える人に見え、決めた予定にも入る', async ({ page, browser }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('終わりのある日程'))
    await setTime(page, '13:00', '17:00')
    await pressDay(page, dayLabel(10))
    // 選ばなければ「未定」。書き忘れが「なし」に見えないようにする
    const party = page.getByRole('radiogroup', { name: '懇親会' })
    await expect(party.getByRole('radio', { name: '未定' })).toBeChecked()
    await party.getByRole('radio', { name: 'あり' }).check()
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    // ログインせずに答える人にも見える
    const guest = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage()
    await guest.goto(await answerUrl(page.url()))
    for (const viewer of [page, guest]) await expect(viewer.getByText('懇親会: あり')).toBeVisible()
    await guest.context().close()

    await page.getByRole('link', { name: '日程を決める' }).click()
    await expect(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(10))} 13:00〜17:00`) })).toBeChecked()
    await expect(party.getByRole('radio', { name: 'あり' })).toBeChecked()
    await pressAndAgree(page.getByRole('button', { name: 'この日程に決める' }))
    await page.waitForURL(/\/activity-schedules\//)
    await expect(page.getByRole('row', { name: /^日時/ })).toContainText(`${dayLabel(10, 'date')} 13:00〜17:00`)
    await expect(page.getByRole('row', { name: '懇親会 あり' })).toBeVisible()
  })

  test('曜日を押すと、出ている月のその曜日がまとめて入る。過ぎた日は入らない', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await setTime(page, '19:00')
    // 今日の曜日で試す。今日から後ろだけが入る
    const weekday = dayLabel(0).slice(-2, -1)
    const button = page.getByRole('button', { name: `${weekday}曜日をまとめて選ぶ` })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    const rows = candidateRows(page)
    await expect(rows.first()).toContainText(dayLabel(0))
    const count = await rows.count()
    expect(count).toBeGreaterThanOrEqual(2)
    for (let i = 0; i < count; i++) await expect(rows.nth(i)).toContainText(dayLabel(i * 7))

    await button.click()
    await expect(rows).toHaveCount(0)

    // 押せるのは今日から
    await expect(page.locator('.day-picker .day:enabled').first().and(page.getByRole('button', { name: dayLabel(0) }))).toBeVisible()
  })

  test('全部 ○ を押してから、違う日だけ直して答えられる。表の自分の名前を押すと、直す欄へ移る', async ({ page }) => {
    const me = await loginAsNewMember(page)
    await createPoll(page, uniqueTitle('まとめて回答'))
    await page.getByRole('button', { name: /^全部 ○/ }).click()
    await page.getByRole('radiogroup').nth(1).getByRole('radio', { name: '不参加', exact: true }).check()
    await page.getByRole('button', { name: '入力する', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: '回答を保存しました' })).toBeVisible()

    await expect.poll(() => marksOf(page, me.name)).toEqual(['参加', '不参加'])
    await page.locator('.board-table').getByRole('link', { name: me.name }).click()
    await expect(page.getByRole('heading', { name: '出欠を変更する' })).toBeInViewport()
  })

  test('スマホの幅でも、10人の答えとコメントが横に送らずに見える。長いコメントは、続きを押すと開く', async ({ page }) => {
    const names = ['相川', '井上', '上田', '江口', '小野', '加藤', '木村', '久保', '小林', '佐々木 太郎（見学）']
    const day = nextYear('10-23')
    const poll = await withDatabase((prisma) =>
      prisma.poll.create({ data: { title: uniqueTitle('10人の表'), options: { create: [10, 13, 16].map((hour) => ({ startsAt: new Date(`${day}T${hour}:00:00.000Z`) })) } }, select: { id: true, options: { orderBy: { startsAt: 'asc' } } } }),
    )
    const long = `${'長い用事があります。'.repeat(29)}終わりの一言です。`
    await withDatabase(async (prisma) => {
      for (const [index, name] of names.entries())
        await prisma.pollGuest.create({ data: { pollId: poll.id, name, comment: index === 0 ? long : index % 2 ? '17日は13:00から。その前は仕事' : null, answers: { create: poll.options.map(({ id }) => ({ optionId: id, value: 'yes' })) } } })
    })
    await loginAsNewMember(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/polls/${poll.id}`)
    const table = page.locator('.board-table')
    await table.scrollIntoViewIfNeeded()
    for (const name of names) await expect(table.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 0.9 })
    // コメントは表の中の、いちばん下の行。見出しだけでなく、1つずつ見える
    await expect(page.locator('.board-table tbody tr').last().getByRole('rowheader', { name: 'コメント' })).toBeVisible()
    const comments = table.getByText('17日は13:00から。その前は仕事')
    await expect(comments).toHaveCount(5)
    for (const comment of await comments.all()) await expect(comment).toBeInViewport({ ratio: 0.9 })
    expect(await overlapped(page)).toEqual([])
    const whole = page.getByRole('dialog', { name: '相川 さんのコメント' })
    await expect(whole).toBeHidden()
    await table.getByRole('button', { name: '相川 さんのコメントの続き' }).click()
    await expect(whole.getByText('終わりの一言です。')).toBeInViewport()
    // 「閉じる」を続けて2回押して、2回目が後ろのボタンに当たっても、回答を送らない
    const later = (await page.evaluate(() => performance.now())) + 20_000
    await tapAt(whole.getByRole('button', { name: '閉じる' }), later)
    await expect(whole).toBeHidden()
    expect(await tapAt(page.getByRole('button', { name: SAVE }), later + 300)).toBe(false)

    // 短いコメントを長く直して保存しても、読み込み直さずに収まる
    for (const comment of ['短い', '17日は仕事のあとに行くので、19時を過ぎると思います。先に始めてください']) {
      await page.getByLabel('コメント', { exact: true }).fill(comment)
      await pressByKey(page.getByRole('button', { name: SAVE }))
      await expect(table.locator('.board-comment').filter({ hasText: comment })).toBeVisible()
      expect(await overlapped(page)).toEqual([])
    }

    // いちばん狭い iPhone の幅。表だけが横に動き、ページははみ出さない
    await page.setViewportSize({ width: 320, height: 568 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })

  test('「何時から何時」の表は、9人まで横に送らずに見える。20人なら、日付と時間を残して横に送れる', async ({ page }) => {
    // CI の字は iPhone より幅が広いので、ここでは3けたの日で見る。4けたの日は scripts/iphone/site.js で見る
    const day = nextYear('02-14')
    const at = (time: string) => new Date(`${day}T${time}:00.000Z`)
    const names = Array.from({ length: 20 }, (_, i) => `見学${i + 1}`)
    const create = (count: number) =>
      withDatabase(async (prisma) => {
        const poll = await prisma.poll.create({
          data: { title: uniqueTitle(`${count}人の表`), options: { create: [{ startsAt: at('13:00'), endsAt: at('17:00') }, { startsAt: at('18:00'), endsAt: at('21:00') }] } },
          select: { id: true, options: { select: { id: true } } },
        })
        for (const name of names.slice(0, count)) await prisma.pollGuest.create({ data: { pollId: poll.id, name, answers: { create: poll.options.map(({ id }) => ({ optionId: id, value: 'yes' })) } } })
        return poll.id
      })
    const ids = [await create(9), await create(20)]
    await loginAsNewMember(page)
    await page.setViewportSize({ width: 390, height: 844 })
    const table = page.locator('.board-table')
    const person = (name: string) => table.getByRole('link', { name, exact: true })
    // 左に送った人は、残した日付と時間の列の後ろに入る。画面の中にはいるので、toBeInViewport では分からない
    const isBehindDates = (name: string) => person(name).evaluate((link) => link.getBoundingClientRect().right <= link.closest('table')!.querySelector('.board-time')!.getBoundingClientRect().right + 1)

    await page.goto(`/polls/${ids[0]}`)
    await table.scrollIntoViewIfNeeded()
    for (const name of names.slice(0, 9)) await expect(person(name)).toBeInViewport({ ratio: 0.9 })
    await expect(page.getByRole('button', { name: /^右に/ })).toHaveCount(0)
    expect(await overlapped(page)).toEqual([])

    await page.goto(`/polls/${ids[1]}`)
    await table.scrollIntoViewIfNeeded()
    await expect(person('見学20')).not.toBeInViewport()
    // 続きが右にあることと、その人数が分かる。ボタンでも送れる
    const [left, right] = [page.getByRole('button', { name: /^‹ 左に\d+人$/ }), page.getByRole('button', { name: /^右に\d+人 ›$/ })]
    await expect(left).toHaveCount(0)
    expect(await isBehindDates('見学1')).toBe(false)
    const outside = Number((await right.innerText()).match(/\d+/)![0])
    expect(outside).toBeGreaterThan(8)
    await right.click()
    await expect(left).toBeVisible()
    await expect.poll(() => isBehindDates('見学1')).toBe(true)
    // 右の端まで送っても、日付と時間は左に並んだまま見える
    await person('見学20').scrollIntoViewIfNeeded()
    await expect(right).toHaveCount(0)
    await expect(person('見学20')).toBeInViewport({ ratio: 0.9 })
    await expect.poll(() => isBehindDates('見学1')).toBe(true)
    const row = dayRows(page).first()
    const [date, time, last] = await row.evaluate((element) => [...element.querySelectorAll('.board-day, .board-time, td:last-child')].map((cell) => cell.getBoundingClientRect()).map(({ left, right }) => ({ left, right })))
    expect(date.left).toBeGreaterThanOrEqual(0)
    expect(time.left).toBeGreaterThanOrEqual(date.right - 2)
    expect(last.left).toBeGreaterThanOrEqual(time.right - 2)
    await expect(row.getByText('13:00〜17:00')).toBeInViewport({ ratio: 0.9 })

    // 答える欄も表も、時間は途中で折れない（いちばん狭い iPhone の幅まで）
    for (const width of [390, 375, 320]) {
      await page.setViewportSize({ width, height: 844 })
      for (const time of await page.getByText('13:00〜17:00', { exact: true }).all()) {
        expect(await time.evaluate((element) => element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight))).toBeLessThan(1.6)
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })

  test('○ の多い日が、来られない人の名前と一緒に上に出る。「この日に決める」で、その日を選んだ画面が開く', async ({ page, browser }) => {
    const title = uniqueTitle('多い日')
    const author = await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)
    const top = (viewer: Page) => viewer.getByRole('region', { name: '集まれる人が多い日' })
    // 1人だけでは出さない
    await answer(page, pollUrl, ['no', 'yes'], '後ろの日がいいです')
    await expect(top(page)).toHaveCount(0)
    const other = await newPageAs(browser, 'member2')
    await answer(other, pollUrl, ['yes', 'yes'])
    const rows = top(other).getByRole('listitem')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText(`${dayLabel(17, 'slash').split(' ')[0]} 19:00`)
    await expect(rows.nth(0)).toContainText('2人')
    await expect(rows.nth(0)).toContainText('来られない人: なし（答えた2人のうち）')
    await expect(rows.nth(1)).toContainText(`来られない人: ${author.name}`)
    // あとから足した候補に答えていない人も、名前が出る
    const [pollId, added] = [pollUrl.split('/').pop()!, addDays(instantToWallClock(new Date()), 30)]
    await withDatabase((prisma) => prisma.pollOption.create({ data: { pollId, startsAt: added } }))
    await answer(other, pollUrl, ['yes', 'yes', 'yes'])
    await expect(rows.nth(2)).toContainText(`未回答の人: ${author.name}`)
    await expect(rows.nth(2)).not.toContainText('来られない人')
    // 作った人でも管理者でもなければ、決めるリンクは出ない。ログインしていない人にも出ない
    await expect(top(other).getByRole('link')).toHaveCount(0)
    const outside = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const guest = await outside.newPage()
    await guest.goto(await answerUrl(pollUrl))
    await expect(top(guest).getByRole('listitem')).toHaveCount(3)
    await expect(top(guest).getByRole('link')).toHaveCount(0)

    // ○ がいちばん多い日でなくても、押した日が選ばれている
    await page.goto(pollUrl)
    await top(page).getByRole('listitem').nth(1).getByRole('link', { name: 'この日に決める »' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '日程を決める' })).toBeVisible()
    await expect(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(10))} 19:00`) })).toBeChecked()
    // 開いている間に候補から外れた日なら、どれも選ばれていない
    await page.goto(`${pollUrl}/decide?option=removed`)
    await expect(page.getByText('選んだ日時は、候補から外れています。')).toBeVisible()
    await expect(page.getByRole('radio', { name: / 19:00/ }).first()).not.toBeChecked()
    await expect(page.getByRole('radio', { name: / 19:00/ }).nth(1)).not.toBeChecked()
    await outside.close()
    await other.context().close()
  })

  test('回答のある候補を外すと、消える回答の数が保存の前に出る。戻すこともできる', async ({ page }) => {
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, uniqueTitle('候補を外す'))
    await answer(page, pollUrl, ['yes', 'yes'])
    await page.goto(`${pollUrl}/edit`)
    const lost = page.getByText(`${dayLabel(10)} 19:00 の回答1件が消えます。`)
    await page.getByRole('button', { name: `${dayLabel(10)} 19:00 を外す` }).click()
    await expect(lost).toBeVisible()
    await page.getByRole('button', { name: `${dayLabel(10)} 19:00 を戻す` }).click()
    await expect(lost).toHaveCount(0)
    await expect(candidateRows(page)).toHaveCount(2)

    // 終わりを足しても、回答は消えない。始まりを変えると消える。戻すと、変えたあとの候補は残らない
    const row = candidateRows(page).first()
    await changeRow(row, '19:00', '21:00')
    await expect(row).toContainText('19:00〜21:00')
    await expect(lost).toHaveCount(0)
    await row.getByLabel(/の始まり$/).fill('18:30')
    await expect(lost).toBeVisible()
    await page.getByRole('button', { name: `${dayLabel(10)} 19:00 を戻す` }).click()
    await expect(row.locator('strong')).toHaveText('19:00')
    await expect(candidateRows(page)).toHaveCount(2)

    // 終わりを足し、候補も足す。前に答えた人には、まだ答えていない候補があることを知らせる
    await row.getByLabel(/の終わり$/).fill('21:00')
    await setTime(page, '19:00')
    await pressDay(page, dayLabel(24))
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(pollUrl)
    await expect(page.getByText('未回答の候補が1件あります。')).toBeVisible()
    await expect(page.getByText(/一部未回答（1名）/)).toBeVisible()
    const first = page.getByRole('radiogroup').nth(0)
    await expect(first).toHaveAccessibleName(/19:00〜21:00/)
    await expect(first.getByRole('radio', { name: '参加', exact: true })).toBeChecked()
  })

  test('予定のある日には印が付く。候補に入れると、予定の名前が出る', async ({ page }) => {
    const title = uniqueTitle('重なる予定')
    const start = `${addDays(instantToWallClock(new Date()), 10).toISOString().slice(0, 10)}T13:00:00.000Z`
    await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, date: new Date(start) } }))
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await setTime(page, '19:00')
    await pressDay(page, dayLabel(10))
    // 同じ日に、ほかの試しの予定が並ぶことがある
    const day = page.locator('.day-picker').getByRole('button', { name: dayLabel(10) })
    await expect(day).toHaveAttribute('aria-pressed', 'true')
    await expect(day).toHaveAccessibleName(new RegExp(`予定: .*13:00 ${title}`))
    await expect(candidateRows(page).first()).toContainText(`13:00 ${title}`)
  })

  test('作った直後は、メンバーに知らせるボタンが上に出る。コピーした文面には、ログインせずに答えられる URL が入る', async ({ page, browserName }) => {
    const title = uniqueTitle('知らせる')
    await loginAsNewMember(page)
    await createPoll(page, title)
    const copy = page.getByRole('button', { name: '案内文をコピー' })
    await expect(copy).toBeInViewport()
    const text = await copiedText(page, copy, browserName)
    expect(text).toContain(`【日程調整】${title}`)
    expect(text).toMatch(new RegExp(`回答はこちらから\\n${escapeRegExp(new URL(page.url()).origin)}/answer/[0-9a-f]{32}$`))
  })

  test('催促の文面には、見ている本人の名前を入れない（自分あての催促にしない）', async ({ page, browserName }) => {
    const title = uniqueTitle('催促の相手')
    const me = await loginAsNewMember(page)
    await createPoll(page, title)
    const text = await copiedText(page, page.getByRole('button', { name: '催促の文面をコピー' }), browserName)
    expect(text).toContain(`【日程調整】${title}`)
    // ほかのメンバーの名前は並ぶ
    expect(text).toMatch(/さん/)
    expect(text).not.toContain(`${me.name}さん`)
  })

  test('コピーできないときは、文面が画面に出て、手で選べる', async ({ page }) => {
    const title = uniqueTitle('コピーできない')
    await loginAsNewMember(page)
    await createPoll(page, title)
    await replaceClipboard(page, 'refuse')
    await page.getByRole('button', { name: '案内文をコピー' }).click()
    const byHand = page.getByLabel('コピーできませんでした')
    await expect(byHand).toHaveValue(new RegExp(`${title}[\\s\\S]*/answer/[0-9a-f]{32}$`))
    await expect(byHand).toBeInViewport({ ratio: 1 })
    await byHand.focus()
    expect(await byHand.evaluate((area: HTMLTextAreaElement) => area.selectionEnd - area.selectionStart === area.value.length)).toBe(true)
    // もう一度押して成功したら、文面は消える
    await replaceClipboard(page, 'record')
    await page.getByRole('button', { name: '案内文をコピー' }).click()
    await expect(page.getByRole('button', { name: 'コピーしました' })).toBeVisible()
    await expect(byHand).toHaveCount(0)
  })

  test('ログインせずに、名前を入れて答え、直して、消せる。決めると、予定に名前が出る', async ({ page, browser }) => {
    const title = uniqueTitle('ログインなし')
    const author = await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)
    await answer(page, pollUrl, ['yes', 'no'])

    const outside = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const guest = await outside.newPage()
    const guestUrl = await answerUrl(pollUrl)
    await guest.goto(guestUrl)
    await expect(guest.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(guest.getByText('新曲を合わせます')).toBeVisible()
    await expect.poll(() => marksOf(guest, author.name)).toEqual(['参加', '不参加'])
    // ログインしている人にだけ見せるものは出ない
    await expect(guest.getByText('未回答')).toHaveCount(0)
    await expect(guest.getByText('に作成')).toHaveCount(0)
    const { id: authorId } = await withDatabase((prisma) => prisma.user.findUniqueOrThrow({ where: { email: author.email }, select: { id: true } }))
    expect(await guest.content()).not.toContain(authorId)
    await expect(guest.getByRole('button', { name: '案内文をコピー' })).toHaveCount(0)
    await expect(guest.getByRole('link', { name: '日程を決める' })).toHaveCount(0)

    // 名前が無ければ、送れない。選んでいない日は × になっている
    await guest.getByRole('link', { name: '出欠を入力する' }).click()
    await expect(guest.getByLabel('名前')).toBeInViewport()
    await guest.getByLabel('名前').fill('体験の佐藤')
    await guest.getByRole('radiogroup').nth(1).getByRole('radio', { name: '参加', exact: true }).check()
    await guest.getByLabel('コメント').fill('ベースを持って行きます')
    await guest.getByRole('button', { name: SAVE }).click()
    // 欄が空に戻っても、だれの回答を保存したかが分かり、そこから直せる
    const saved = guest.getByRole('status').filter({ hasText: '「体験の佐藤」の回答を保存しました' })
    await expect(saved).toBeInViewport()
    await expect(saved.getByRole('link', { name: '直す' })).toHaveAttribute('href', /\?edit=c[a-z0-9]+#answer$/)
    await expect.poll(() => marksOf(guest, '体験の佐藤')).toEqual(['不参加', '参加'])
    expect(await commentOf(guest, '体験の佐藤')).toBe('ベースを持って行きます')
    // この端末で答えたので、上のボタンが、自分の回答を直す所へ進むボタンに変わる。読み込み直しても同じ
    const own = guest.getByRole('link', { name: '自分の回答を直す' })
    await expect(own).toBeVisible()
    await expect(guest.getByRole('link', { name: '出欠を入力する' })).toHaveCount(0)
    await guest.reload()
    await expect(own).toBeVisible()
    // 欄は、次の人のために空に戻る。同じ名前では入れられない。その回答を直す所へ進める
    await expect(guest.getByLabel('名前')).toHaveValue('')
    await guest.getByLabel('名前').fill('体験の佐藤')
    await guest.getByRole('button', { name: SAVE }).click()
    await expect(guest.getByRole('alert').filter({ hasText: '「体験の佐藤」は回答済みです。別の人なら、名前を変えてください。' })).toBeInViewport()
    await guest.getByRole('link', { name: 'この回答を直す »' }).click()
    await expect(guest.getByRole('heading', { name: '出欠を変更する' })).toBeInViewport()
    await expect(guest.getByLabel('名前')).toHaveValue('体験の佐藤')
    // 直しに行ったので、断られた入力の続きは残らない（次に開いた人の欄に、前の人の名前を出さない）
    await guest.goto(guestUrl)
    await expect(guest.getByRole('heading', { name: '出欠を入力する' })).toBeVisible()
    // 入力の続きが戻るのは、画面の準備のあと。「自分の回答を直す」も、準備のあとに出る
    await expect(own).toBeVisible()
    await expect(guest.getByLabel('名前')).toHaveValue('')
    // 上のボタンからも、同じ所へ進む
    await own.click()
    await expect(guest).toHaveURL(/\?edit=c[a-z0-9]+#answer$/)
    await expect(guest.getByRole('heading', { name: '出欠を変更する' })).toBeInViewport()
    await expect(guest.getByLabel('名前')).toHaveValue('体験の佐藤')
    // 直す欄を開いている間は、上のボタンが、新しく答える欄へ戻るボタンになる。続けて別の人が答えても、前の人の回答は変わらない
    await expect(own).toHaveCount(0)
    await guest.getByRole('link', { name: '出欠を入力する' }).click()
    await expect(guest.getByRole('heading', { name: '出欠を入力する' })).toBeInViewport()
    await expect(guest.getByLabel('名前')).toHaveValue('')
    await guest.getByLabel('名前').fill('体験の鈴木')
    await guest.getByRole('button', { name: SAVE }).click()
    const fixSecond = guest.getByRole('status').filter({ hasText: '「体験の鈴木」の回答を保存しました' }).getByRole('link', { name: '直す' })
    const secondHref = (await fixSecond.getAttribute('href'))!
    await expect.poll(() => marksOf(guest, '体験の鈴木')).toEqual(['不参加', '不参加'])
    await expect.poll(() => marksOf(guest, '体験の佐藤')).toEqual(['不参加', '参加'])
    // 覚えるのは、最後に答えた人の回答。表の名前から、ほかの人の回答を直しても、入れ替えない
    await expect(own).toHaveAttribute('href', secondHref)
    await guest.getByRole('link', { name: '体験の佐藤' }).click()
    await expect(guest.getByRole('heading', { name: '出欠を変更する' })).toBeInViewport()
    await expect(guest.getByLabel('名前')).toHaveValue('体験の佐藤')
    await guest.getByRole('radiogroup').nth(0).getByRole('radio', { name: '未定', exact: true }).check()
    await pressByKey(guest.getByRole('button', { name: SAVE }))
    await expect.poll(() => marksOf(guest, '体験の佐藤')).toEqual(['未定', '参加'])
    await guest.goto(guestUrl)
    await expect(own).toHaveAttribute('href', secondHref)
    // 覚えた回答を消すと、上のボタンは「出欠を入力する」に戻る（消された回答へは案内しない）
    await own.click()
    await expect(guest.getByLabel('名前')).toHaveValue('体験の鈴木')
    await pressAndAgree(guest.getByRole('button', { name: 'この回答を削除' }))
    await expect(guest.getByRole('link', { name: '体験の鈴木' })).toHaveCount(0)
    await expect(guest.getByRole('link', { name: '出欠を入力する' })).toBeVisible()
    await expect(own).toHaveCount(0)

    // メンバーが、登録していない人の分を足して、消す
    await page.goto(pollUrl)
    await expect(page.getByText('回答者 2名')).toBeVisible()
    await page.getByRole('link', { name: '登録していない人の分を入力する »' }).click()
    await page.getByLabel('名前').fill('間違えた名前')
    await page.getByRole('button', { name: SAVE }).click()
    await expect.poll(() => marksOf(page, '間違えた名前')).toEqual(['不参加', '不参加'])
    await page.getByRole('link', { name: '間違えた名前' }).click()
    await pressAndAgree(page.getByRole('button', { name: 'この回答を削除' }))
    await expect(page).toHaveURL(pollUrl)
    // ログインしている人が入れた分は、「自分の回答」として覚えない（覚えたものは、回答を消しても残るので、ここで見る）
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('bold-answered:')))).toEqual([])
    await expect(page.getByText('回答者 2名')).toBeVisible()

    // 決めると、予定の出欠の表に、登録していない人の名前が出る。回答のページでは、もう答えられない
    await page.getByRole('link', { name: '日程を決める' }).click()
    await page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(17))} 19:00`) }).check()
    await booking(page).getByRole('radio', { name: '済み' }).check()
    await pressAndAgree(page.getByRole('button', { name: 'この日程に決める' }))
    await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('row').filter({ hasText: '○ 参加' })).toContainText('登録していない人（1）: 体験の佐藤')
    await guest.goto(guestUrl)
    await expect(guest.getByText(`${dayLabel(17, 'date')} 19:00 に決定`)).toBeVisible()
    await expect(guest.getByRole('button', { name: SAVE })).toHaveCount(0)
    await expect(guest.getByRole('link', { name: '予定を見る »' })).toHaveCount(0)
    await outside.close()
  })

  test('回答用のリンクは、登録している人が開くと自分のページへ移る。鍵が違えば見られない', async ({ page, browser }) => {
    const me = await loginAsNewMember(page)
    const pollUrl = await createPoll(page, uniqueTitle('リンクを開く'))
    const guestUrl = await answerUrl(pollUrl)
    const outside = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const guest = await outside.newPage()

    // ログインし忘れて、自分の名前で答えた
    const opened = await guest.goto(guestUrl)
    // 回答者の名前が載るので、検索に載せない（ページの中と、応答の見出しの両方で断る）
    await expect(guest.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    expect(opened?.headers()['x-robots-tag']).toBe('noindex, nofollow, noimageindex')
    await guest.getByLabel('名前').fill(me.name)
    await guest.getByRole('radiogroup').nth(0).getByRole('radio', { name: '参加', exact: true }).check()
    await guest.getByRole('button', { name: SAVE }).click()
    await expect.poll(() => marksOf(guest, me.name)).toEqual(['参加', '不参加'])

    // ログインして開くと、その回答が入っている。変更すると自分の回答になり、2人に増えない
    await page.goto(guestUrl)
    await expect(page).toHaveURL(pollUrl)
    await expect(page.getByText('ログインせずに入力された')).toBeVisible()
    await expect(page.getByRole('radiogroup').nth(0).getByRole('radio', { name: '参加', exact: true })).toBeChecked()
    await page.getByRole('radiogroup').nth(1).getByRole('radio', { name: '未定', exact: true }).check()
    await page.getByRole('button', { name: SAVE }).click()
    await expect(page.getByRole('heading', { name: '出欠を変更する' })).toBeVisible()
    await expect(page.getByText('回答者 1名')).toBeVisible()
    await expect.poll(() => marksOf(page, me.name)).toEqual(['参加', '未定'])

    // 登録している人の回答は、ログインしていない人には直せない。消えた回答を直す URL を開くと、新しく入力する欄になる
    await guest.goto(`${guestUrl}?edit=unknown`)
    await expect(guest.getByRole('heading', { name: '出欠を入力する' })).toBeVisible()
    await expect(guest.getByText('直そうとした回答は、削除されています。新しく入力してください。')).toBeVisible()
    await expect(guest.getByLabel('名前')).toHaveValue('')
    await expect(guest.locator('.board-table').getByRole('link')).toHaveCount(0)

    const wrong = await guest.goto(`${guestUrl.slice(0, -1)}${guestUrl.endsWith('0') ? '1' : '0'}`)
    expect(wrong?.status()).toBe(404)
    // 日程調整のページそのものは、これまでどおりログインが要る
    await guest.goto(pollUrl)
    await expect(guest).toHaveURL(/\/auth\/signin/)
    await outside.close()
  })

  test('遅い回線で、画面の準備が終わる前でも、名前を入れて答えられる', async ({ page, browser }) => {
    await loginAsNewMember(page)
    const guestUrl = await answerUrl(await createPoll(page, uniqueTitle('準備の前に答える')))
    const slow = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } })
    const guest = await slow.newPage()
    await guest.goto(guestUrl)
    await guest.getByLabel('名前').fill('急ぐ人')
    await guest.getByRole('radiogroup').nth(0).getByRole('radio', { name: '参加', exact: true }).check()
    await guest.getByRole('button', { name: SAVE }).click()
    await expect(guest.getByRole('status').filter({ hasText: '回答を保存しました' })).toBeVisible()
    expect(await marksOf(guest, '急ぐ人')).toEqual(['参加', '不参加'])

    // 断られたときは、選んだものが残らない。気づかずに全部 × で送らないように、選んでいない状態で出る
    await guest.getByLabel('名前').fill('急ぐ人')
    await guest.getByRole('button', { name: SAVE }).click()
    await expect(guest.getByRole('alert').filter({ hasText: '回答済みです' })).toBeVisible()
    await expect(guest.getByRole('radio', { checked: true })).toHaveCount(0)
    await slow.close()
  })

  test('締切を入れると、前日に催促のメールが届くことが画面に出る。前日になったら出さない', async ({ page }) => {
    const notice = page.getByText('締切の前日の18時台にメールが届きます')
    const seed = (days: number) =>
      withDatabase((prisma) => {
        const today = instantToWallClock(new Date())
        return prisma.poll.create({
          data: { title: uniqueTitle('締切のある日程調整'), kind: 'activity', deadline: addDays(today, days), options: { create: [{ startsAt: addDays(today, 10) }] } },
          select: { id: true },
        })
      })
    const [far, near] = [await seed(2), await seed(1)]
    await loginAsNewMember(page)
    await page.goto(`/polls/${far.id}`)
    await expect(notice).toBeVisible()
    await page.goto(`/polls/${near.id}`)
    await expect(page.getByRole('button', { name: '催促の文面をコピー' })).toBeVisible()
    await expect(notice).toHaveCount(0)
  })

  test('決まったあとのページは、予定のいまの題名・日時・場所を出す。予定が消えたら、ログインしていない人にも分かる', async ({ page, browser }) => {
    const [title, renamed] = [uniqueTitle('決まったあと'), uniqueTitle('直した予定')]
    const today = instantToWallClock(new Date())
    const at = (days: number, hour: number) => new Date(addDays(today, days).setUTCHours(hour, 0, 0, 0))
    // 10日後の 13:00 に決めたあと、予定を 12日後の 14:00〜17:00・別の場所に直した形
    const { id, shareKey, scheduleId } = await withDatabase(async (prisma) => {
      const schedule = await prisma.activitySchedule.create({ data: { title: renamed, content: '', date: at(12, 14), endsAt: at(12, 17), location: 'スタジオ難波' }, select: { id: true } })
      const poll = await prisma.poll.create({
        data: { title, kind: 'activity', location: 'スタジオ梅田', status: 'decided', deadline: at(5, 0), activityScheduleId: schedule.id, options: { create: [{ startsAt: at(10, 13) }, { startsAt: at(17, 13) }] } },
        select: { id: true, shareKey: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } },
      })
      await prisma.poll.update({ where: { id: poll.id }, data: { decidedOptionId: poll.options[0].id } })
      return { id: poll.id, shareKey: poll.shareKey, scheduleId: schedule.id }
    })
    const decided = `${dayLabel(12, 'date')} 14:00〜17:00 に決定`
    const outside = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const guest = await outside.newPage()
    await loginAsNewMember(page)
    for (const [viewer, url] of [[guest, `/answer/${shareKey}`], [page, `/polls/${id}`]] as const) {
      await viewer.goto(url)
      await expect(viewer.getByRole('heading', { level: 1, name: renamed })).toBeVisible()
      await expect(viewer.getByText(decided)).toBeVisible()
      await expect(viewer.getByText('スタジオ難波')).toBeVisible()
      await expect(viewer.getByText('スタジオ梅田')).toHaveCount(0)
      // 予定を別の日時に直したあとは、表のどの候補にも「決定」を付けない
      await expect(viewer.locator('.board-table .board-best')).toHaveCount(0)
      // 決まったあとは、回答の締切を出さない（もう要らない）
      await expect(viewer.getByText('回答の締切')).toHaveCount(0)
    }
    // 予定が残っている間は、受付中に戻せない（管理者にも出さない）
    const admin = await newPageAs(browser, 'admin')
    await admin.goto(`/polls/${id}`)
    await expect(admin.getByRole('button', { name: 'この日程調整を削除' })).toBeVisible()
    await expect(admin.getByRole('button', { name: '受付中に戻す' })).toHaveCount(0)
    await page.goto('/polls')
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: renamed })).toContainText(`${dayLabel(12)} 14:00〜17:00 に決定`)

    // 予定を消すと、日程調整に残っている内容に戻り、消されたことが出る
    await withDatabase((prisma) => prisma.activitySchedule.delete({ where: { id: scheduleId } }))
    for (const [viewer, url] of [[guest, `/answer/${shareKey}`], [page, `/polls/${id}`]] as const) {
      await viewer.goto(url)
      await expect(viewer.getByRole('heading', { level: 1, name: title })).toBeVisible()
      await expect(viewer.getByText(`${dayLabel(10, 'date')} 13:00 に決定`)).toBeVisible()
      await expect(viewer.getByText('予定は削除されました。')).toBeVisible()
      await expect(viewer.getByText('スタジオ梅田')).toBeVisible()
      await expect(viewer.locator('.board-table .board-best')).toHaveText('決定')
    }
    // 予定を消したあとは、管理者が受付中に戻して、決め直せる。作った人でも管理者でもないメンバーには出ない
    await expect(page.getByRole('button', { name: '受付中に戻す' })).toHaveCount(0)
    await admin.reload()
    const reopen = admin.getByRole('button', { name: '受付中に戻す' })
    await reopen.click()
    await expect(askBox(admin)).toContainText('回答はそのまま残り、日程を決め直せます。')
    await pressByKey(askBox(admin).getByRole('button', { name: 'キャンセル' }))
    await expect(admin.getByText('予定は削除されました。')).toBeVisible()
    await pressAndAgree(reopen)
    await expect(admin.getByText('予定は削除されました。')).toHaveCount(0)
    await expect(admin.getByRole('link', { name: '日程を決める' })).toBeVisible()
    // 受付中に戻ると、回答の締切がまた出る
    await expect(admin.getByText(`回答の締切: ${dayLabel(5)}`)).toBeVisible()
    await outside.close()
  })

  test('題名の下の行は、スマホの幅でも、「予定の種類」「懇親会」が言葉の途中で折れない', async ({ page }) => {
    const title = uniqueTitle('折れない行')
    const { id } = await withDatabase((prisma) =>
      prisma.poll.create({ data: { title, kind: 'activity', location: 'スタジオ梅田 第3スタジオ', afterParty: true, options: { create: [{ startsAt: new Date('2037-02-11T13:00:00Z') }] } }, select: { id: true } }),
    )
    await page.setViewportSize({ width: 320, height: 640 })
    await loginAsNewMember(page)
    await page.goto(`/polls/${id}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    // 行が折れるのは、項目と項目の間だけ（1つの項目が、2行にまたがらない）
    for (const item of ['予定の種類: 練習', '懇親会: あり']) expect(await page.getByText(item, { exact: true }).evaluate((element) => element.getClientRects().length), item).toBe(1)
  })

  test('日程を決める画面は、過ぎた日が最多でも、先の日を選んで開く', async ({ page }) => {
    const title = uniqueTitle('過ぎた日が最多')
    const me = await loginAsNewMember(page)
    const today = instantToWallClock(new Date())
    const at = (days: number) => new Date(addDays(today, days).setUTCHours(19, 0, 0, 0))
    // きのうの候補に ○、10日後の候補に ×（候補の日が、答えを集めている間に過ぎた形）
    const { id } = await withDatabase(async (prisma) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: me.email }, select: { id: true } })
      const poll = await prisma.poll.create({
        data: { title, kind: 'activity', userId: user.id, options: { create: [{ startsAt: at(-1) }, { startsAt: at(10) }] } },
        select: { id: true, options: { orderBy: { startsAt: 'asc' }, select: { id: true } } },
      })
      await prisma.pollResponse.create({ data: { pollId: poll.id, userId: user.id, answers: { create: [{ optionId: poll.options[0].id, value: 'yes' }, { optionId: poll.options[1].id, value: 'no' }] } } })
      return poll
    })
    await page.goto(`/polls/${id}/decide`)
    await expect(page.getByRole('heading', { level: 1, name: '日程を決める' })).toBeVisible()
    await expect(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(10))} 19:00`) })).toBeChecked()
    await expect(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(-1))} 19:00`) })).not.toBeChecked()
    await expect(page.getByText('選んだ日時は、候補から外れています。')).toHaveCount(0)
    await expect(page.getByText('候補の日時が、どれも過ぎています。')).toHaveCount(0)
    // 「日時」「種類」を選ぶ丸は、ほかの画面の丸と同じ 18px（ブラウザのままの 13px だと、指で押しにくい）
    const width = async (radio: Locator) => (await radio.boundingBox())!.width
    expect(await width(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(10))} 19:00`) }))).toBe(18)
    for (const kind of ['練習', 'ライブ']) expect(await width(page.getByRole('radiogroup', { name: '種類' }).getByRole('radio', { name: kind, exact: true })), kind).toBe(18)

    // 先の候補が無くなったら、どれも選ばずに、理由を出す
    await withDatabase((prisma) => prisma.pollOption.deleteMany({ where: { pollId: id, startsAt: at(10) } }))
    await page.goto(`/polls/${id}/decide`)
    await expect(page.getByText('候補の日時が、どれも過ぎています。下から選ぶか、編集で候補を足してください。')).toBeVisible()
    await expect(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(-1))} 19:00`) })).not.toBeChecked()
  })

  test('締切に過ぎた日を入れると、作れない。入れたものは残り、直せば作れる', async ({ page }) => {
    const title = uniqueTitle('過ぎた締切')
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(title)
    await setTime(page, '19:00')
    await pressDay(page, dayLabel(10))
    await expect(candidateRows(page)).toHaveCount(1)
    const day = (days: number) => addDays(instantToWallClock(new Date()), days).toISOString().slice(0, 10)
    await page.getByLabel('回答の締切').fill(day(-1))
    await page.getByRole('button', { name: '作成する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '締切に、過ぎた日は選べません' })).toBeVisible()
    await expect(page.getByLabel('題名')).toHaveValue(title)
    await expect(candidateRows(page)).toHaveCount(1)
    // 今日なら作れる（その日の終わりまで有効）
    await page.getByLabel('回答の締切').fill(day(0))
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await expect(page.getByText(`回答の締切: ${dayLabel(0)}`)).toBeVisible()

    // 締切が過ぎたあとも、締切を変えなければ、ほかの欄を直せる
    const id = page.url().split('/').at(-1)!
    await withDatabase((prisma) => prisma.poll.update({ where: { id }, data: { deadline: new Date(`${day(-3)}T23:59:00.000Z`) } }))
    await page.goto(`/polls/${id}/edit`)
    await page.getByLabel('題名').fill(`${title} 直した`)
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(`/polls/${id}`)
    await expect(page.getByRole('heading', { level: 1, name: `${title} 直した` })).toBeVisible()
    await expect(page.getByText(`回答の締切: ${dayLabel(-3)}`)).toBeVisible()
  })

  test('パソコンの幅で回答者が多くても、名前は途中で折れない。入りきらない人は、横に送って見る', async ({ page }) => {
    const names = Array.from({ length: 13 }, (_, i) => `見学の高田${i + 1}`)
    const today = instantToWallClock(new Date())
    const poll = await withDatabase(async (prisma) => {
      const created = await prisma.poll.create({
        data: { title: uniqueTitle('13人の表'), kind: 'activity', options: { create: [10, 17].map((days) => ({ startsAt: new Date(addDays(today, days).setUTCHours(19, 0, 0, 0)) })) } },
        select: { id: true, options: { select: { id: true } } },
      })
      for (const [index, name] of names.entries())
        await prisma.pollGuest.create({ data: { pollId: created.id, name, comment: index % 3 ? null : '少し遅れて行きます。先に始めてください', answers: { create: created.options.map(({ id }) => ({ optionId: id, value: 'yes' })) } } })
      return created
    })
    await loginAsNewMember(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(`/polls/${poll.id}`)
    const table = page.locator('.board-table')
    await table.scrollIntoViewIfNeeded()
    // 名前は1行。コメントは、2〜3文字ずつに折れない（1行に5文字より多く入る）
    const lines = (target: Locator) =>
      target.evaluate((element) => {
        const text = document.createRange()
        text.selectNodeContents(element)
        return new Set([...text.getClientRects()].map((line) => Math.round(line.top))).size
      })
    for (const name of names.slice(0, 3)) expect(await lines(table.getByText(name, { exact: true }))).toBe(1)
    const comment = table.locator('.board-comment').first()
    expect(await comment.evaluate((element) => element.getBoundingClientRect().width / parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThan(5)
    // 入りきらない人は、右に送って見る。ページははみ出さない
    await expect(page.getByRole('button', { name: /^右に\d+人 ›$/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })

  test('ログインせずに答えたあと、その回答が消されていたら、名前を押しても知らせは1つだけ出る', async ({ page, browser }) => {
    const title = uniqueTitle('消された回答')
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, title)
    const outside = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const guest = await outside.newPage()
    await guest.goto(await answerUrl(pollUrl))
    await guest.getByRole('link', { name: '出欠を入力する' }).click()
    await guest.getByLabel('名前').fill('体験の佐藤')
    await guest.getByRole('button', { name: SAVE }).click()
    const saved = guest.getByRole('status').filter({ hasText: '回答を保存しました' })
    const gone = guest.getByText('直そうとした回答は、削除されています。新しく入力してください。')
    await expect(saved).toBeVisible()

    // 開いたままの画面の裏で、回答が消される
    const pollId = pollUrl.split('/').at(-1)!
    await withDatabase((prisma) => prisma.pollGuest.deleteMany({ where: { pollId, name: '体験の佐藤' } }))
    await guest.getByRole('link', { name: '体験の佐藤' }).click()
    await expect(gone).toBeVisible()
    await expect(saved).toHaveCount(0)

    // 入れ直して保存すると、「保存しました」だけになる
    await guest.getByLabel('名前').fill('体験の佐藤')
    await pressByKey(guest.getByRole('button', { name: SAVE }))
    await expect(saved).toBeVisible()
    await expect(gone).toHaveCount(0)

    // 入れ直した回答も消されたら、もう1度知らせる（前の「保存しました」を残さない）
    await withDatabase((prisma) => prisma.pollGuest.deleteMany({ where: { pollId, name: '体験の佐藤' } }))
    await guest.getByRole('link', { name: '体験の佐藤' }).click()
    await expect(gone).toBeVisible()
    await expect(saved).toHaveCount(0)
    await outside.close()
  })

  test('上のメニューは、ホームと「AIに頼む」のあとに、使う順に並ぶ', async ({ page }) => {
    await loginAsNewMember(page)
    const labels = await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link').allTextContents()
    expect(labels.slice(0, 8)).toEqual(['ホーム', 'AIに頼む', '日程調整', '練習', 'ライブ', '曲', '活動報告', '集金'])
  })
})
