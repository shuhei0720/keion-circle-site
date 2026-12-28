import { expect, test, type Page } from '@playwright/test'
import { addDays, formatWallClock, instantToWallClock } from '@/lib/wallclock'
import { withDatabase } from './database'
import { copiedText, loginAsAdminRole, loginAsNewMember, newPageAs, pressAndAgree, replaceClipboard, uniqueTitle } from './helpers'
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

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** ログインせずに答えられるページの URL */
async function answerUrl(pollUrl: string): Promise<string> {
  const { shareKey } = await withDatabase((prisma) => prisma.poll.findUniqueOrThrow({ where: { id: pollUrl.split('/').at(-1) }, select: { shareKey: true } }))
  return new URL(`/answer/${shareKey}`, pollUrl).href
}

/** 日程調整を作って、その個別ページまで進む。候補は10日後と17日後の 19:00 */
async function createPoll(page: Page, title: string): Promise<string> {
  await page.goto('/polls/new')
  await page.getByLabel('題名').fill(title)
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
 * 箱の幅は CSS で決めているので、中の文を測る
 */
const overlapped = (page: Page) =>
  page.locator('.board-person > *, .board-comment').evaluateAll((items) =>
    items
      .filter((item) => {
        const text = document.createRange()
        text.selectNodeContents(item)
        const [inner, cell] = [text, item.closest('th, td')!].map((target) => target.getBoundingClientRect())
        return inner.left < cell.left - 1 || inner.right > cell.right + 1
      })
      .map((item) => item.textContent),
  )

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
    // 4人分のログインと操作を通すので、合格するときも、いちばん遅いブラウザでは20秒を超える
    test.setTimeout(60_000)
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
    await early.getByRole('button', { name: 'この日程に決める' }).click()
    await expect(early.getByRole('alert').filter({ hasText: '更新されました' })).toBeVisible()
    await slow.close()

    await page.reload()
    await page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(17))} 19:00`) }).check()
    await page.getByRole('button', { name: 'この日程に決める' }).click()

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

  test('中止すると回答できなくなり、再開するとまた答えられる。削除もできる', async ({ page }) => {
    const title = uniqueTitle('中止と再開')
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
    await page.getByRole('button', { name: 'この日程に決める' }).click()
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

    await pressDay(page, dayLabel(10))
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByText('候補を入れ忘れたときの説明')).toBeVisible()
  })

  test('遅い回線で、画面の準備が終わる前に直した時刻も失わない', async ({ page }) => {
    await loginAsNewMember(page)
    const pollUrl = await createPoll(page, uniqueTitle('遅い回線'))
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await held
      await route.continue()
    })
    await page.goto(`${pollUrl}/edit`, { waitUntil: 'commit' })
    const time = candidateRows(page).first().getByLabel(/の開始時刻/)
    await time.fill('20:45')
    release()
    // 準備が終わってからほかの日を押しても、直した時刻のまま
    const before = await candidateRows(page).count()
    await expect(async () => {
      if ((await candidateRows(page).count()) === before) await pressDay(page, dayLabel(12))
      await expect(candidateRows(page)).toHaveCount(before + 1, { timeout: 500 })
    }).toPass()
    await expect(time).toHaveValue('20:45')
  })

  test('遅い回線で、画面の準備が終わる前に書き足した説明も失わない', async ({ page }) => {
    await loginAsNewMember(page)
    const title = uniqueTitle('説明を書き足す')
    const pollUrl = await createPoll(page, title)
    await page.goto(`${pollUrl}/edit`)
    await page.getByLabel('説明').fill('持ち物: 楽譜')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page).toHaveURL(pollUrl)

    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/_next/static/**/*.js*', async (route) => {
      await held
      await route.continue()
    })
    await page.goto(`${pollUrl}/edit`, { waitUntil: 'commit' })
    const description = page.getByLabel('説明')
    await description.fill('持ち物: 楽譜と弦')
    release()
    // 日を押して候補が増えたら、準備は終わっている
    const before = await candidateRows(page).count()
    await expect(async () => {
      if ((await candidateRows(page).count()) === before) await pressDay(page, dayLabel(12))
      await expect(candidateRows(page)).toHaveCount(before + 1, { timeout: 500 })
    }).toPass()
    await expect(description).toHaveValue('持ち物: 楽譜と弦')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page).toHaveURL(pollUrl)
    await expect(page.getByText('持ち物: 楽譜と弦')).toBeVisible()
  })

  test('候補を外したまま別のページへ行き、「戻る」で帰っても、時刻が別の日に付かない', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('戻る'))
    const rows = candidateRows(page)
    for (const [index, value] of ['13:00', '18:00', '20:00'].entries()) {
      await pressDay(page, dayLabel(10 + index))
      await rows.nth(index).getByLabel(/の開始時刻/).fill(value)
    }
    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await page.goto(`${page.url()}/edit`)
    const times = () => rows.getByLabel(/の開始時刻/).evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
    expect(await times()).toEqual(['13:00', '18:00', '20:00'])

    await pressDay(page, dayLabel(10))
    await expect(rows).toHaveCount(2)
    // サイトの中の移動ではなく、全部を読み込み直す移動
    await page.goto('/privacy')
    await page.goBack()
    await expect(rows).toHaveCount(3)
    // 画面の準備が終わったあとも、保存した時刻のまま
    await pressDay(page, dayLabel(14))
    await expect(rows).toHaveCount(4)
    expect((await times()).slice(0, 3)).toEqual(['13:00', '18:00', '20:00'])
  })

  test('カレンダーで候補を次々に足せる。時刻は日ごとに変えられ、同じ日に2つ入れられる', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('候補を選ぶ'))
    const rows = candidateRows(page)

    // 時刻を変えてから押した日には、変えたあとの時刻が付く。先に押した日は変わらない。並びは日付の順
    await pressDay(page, dayLabel(17))
    await page.getByLabel('開始時刻', { exact: true }).fill('13:00')
    await pressDay(page, dayLabel(18))
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0).getByLabel(/の開始時刻/)).toHaveValue('19:00')
    await expect(rows.nth(1).getByLabel(/の開始時刻/)).toHaveValue('13:00')

    // 選んだ日も、まとめてそろえられる
    await page.getByRole('button', { name: '選んだ日も全部 13:00 にする' }).click()
    await expect(rows.nth(0).getByLabel(/の開始時刻/)).toHaveValue('13:00')

    // 同じ日に、別の時刻を足す
    await page.getByRole('button', { name: `${dayLabel(17)} に時刻を足す` }).click()
    await expect(rows).toHaveCount(3)
    await rows.nth(1).getByLabel(/の開始時刻/).fill('18:30')

    // もう一度押すと外れる
    await pressDay(page, dayLabel(18))
    await expect(rows).toHaveCount(2)

    await page.getByRole('button', { name: '作成する' }).click()
    await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('radiogroup')).toHaveCount(2)
    await expect(page.getByRole('radiogroup', { name: `${dayLabel(17, 'slash').split(' ')[0]} 13:00 の都合` })).toBeVisible()
    await expect(page.getByRole('radiogroup', { name: `${dayLabel(17, 'slash').split(' ')[0]} 18:30 の都合` })).toBeVisible()
  })

  test('曜日を押すと、出ている月のその曜日がまとめて入る。過ぎた日は入らない', async ({ page }) => {
    await loginAsNewMember(page)
    await page.goto('/polls/new')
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
    const day = addDays(instantToWallClock(new Date()), 10).toISOString().slice(0, 10)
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
    await whole.getByRole('button', { name: '閉じる' }).click()
    await expect(whole).toBeHidden()

    // 短いコメントを長く直して保存しても、読み込み直さずに収まる
    for (const comment of ['短い', '17日は仕事のあとに行くので、19時を過ぎると思います。先に始めてください']) {
      await page.getByLabel('コメント', { exact: true }).fill(comment)
      await page.getByRole('button', { name: SAVE }).click()
      await expect(table.locator('.board-comment').filter({ hasText: comment })).toBeVisible()
      expect(await overlapped(page)).toEqual([])
    }

    // いちばん狭い iPhone の幅。表だけが横に動き、ページははみ出さない
    await page.setViewportSize({ width: 320, height: 568 })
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
    // 開いただけでは、全部の時刻を変えるボタンを出さない（押し間違えると回答が消える）
    await expect(page.getByLabel('開始時刻', { exact: true })).toHaveValue('19:00')
    await expect(page.getByRole('button', { name: /選んだ日も全部/ })).toHaveCount(0)
    const lost = page.getByText(`${dayLabel(10)} 19:00 の回答1件が消えます。`)
    await page.getByRole('button', { name: `${dayLabel(10)} 19:00 を外す` }).click()
    await expect(lost).toBeVisible()
    await page.getByRole('button', { name: `${dayLabel(10)} 19:00 を戻す` }).click()
    await expect(lost).toHaveCount(0)
    await expect(candidateRows(page)).toHaveCount(2)

    // 時刻を変えたときも同じ。戻すと、変えたあとの候補は残らない
    const time = candidateRows(page).first().getByLabel(/の開始時刻/)
    await time.fill('18:30')
    await expect(lost).toBeVisible()
    await page.getByRole('button', { name: `${dayLabel(10)} 19:00 を戻す` }).click()
    await expect(time).toHaveValue('19:00')
    await expect(candidateRows(page)).toHaveCount(2)

    // 候補を足すと、前に答えた人には、まだ答えていない候補があることを知らせる
    await pressDay(page, dayLabel(24))
    await page.getByRole('button', { name: '更新する' }).click()
    await page.waitForURL(pollUrl)
    await expect(page.getByText('未回答の候補が1件あります。')).toBeVisible()
    await expect(page.getByText(/一部未回答（1名）/)).toBeVisible()
    await expect(page.getByRole('radiogroup').nth(0).getByRole('radio', { name: '参加', exact: true })).toBeChecked()
  })

  test('予定のある日には印が付く。候補に入れると、予定の名前が出る', async ({ page }) => {
    const title = uniqueTitle('重なる予定')
    const start = `${addDays(instantToWallClock(new Date()), 10).toISOString().slice(0, 10)}T13:00:00.000Z`
    await withDatabase((prisma) => prisma.activitySchedule.create({ data: { title, date: new Date(start) } }))
    await loginAsNewMember(page)
    await page.goto('/polls/new')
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
    await expect(guest.getByRole('status').filter({ hasText: '回答を保存しました' })).toBeInViewport()
    await expect.poll(() => marksOf(guest, '体験の佐藤')).toEqual(['不参加', '参加'])
    expect(await commentOf(guest, '体験の佐藤')).toBe('ベースを持って行きます')
    // 欄は、次の人のために空に戻る。同じ名前では入れられない
    await expect(guest.getByLabel('名前')).toHaveValue('')
    await guest.getByLabel('名前').fill('体験の佐藤')
    await guest.getByRole('button', { name: SAVE }).click()
    await expect(guest.getByRole('alert').filter({ hasText: '表の名前を押してください' })).toBeInViewport()

    // 表の名前を押して、直す
    await guest.getByRole('link', { name: '体験の佐藤' }).click()
    await expect(guest.getByRole('heading', { name: '出欠を変更する' })).toBeInViewport()
    await expect(guest.getByLabel('名前')).toHaveValue('体験の佐藤')
    await guest.getByRole('radiogroup').nth(0).getByRole('radio', { name: '未定', exact: true }).check()
    await guest.getByRole('button', { name: SAVE }).click()
    await expect.poll(() => marksOf(guest, '体験の佐藤')).toEqual(['未定', '参加'])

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
    await expect(page.getByText('回答者 2名')).toBeVisible()

    // 決めると、予定の出欠の表に、登録していない人の名前が出る。回答のページでは、もう答えられない
    await page.getByRole('link', { name: '日程を決める' }).click()
    await page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(dayLabel(17))} 19:00`) }).check()
    await page.getByRole('button', { name: 'この日程に決める' }).click()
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
    await guest.goto(guestUrl)
    await expect(guest.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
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

  test('上のメニューは、ホームと「AIに頼む」のあとに、使う順に並ぶ', async ({ page }) => {
    await loginAsNewMember(page)
    const labels = await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link').allTextContents()
    expect(labels.slice(0, 8)).toEqual(['ホーム', 'AIに頼む', '日程調整', '練習', 'ライブ', '曲', '活動報告', '集金'])
  })
})
