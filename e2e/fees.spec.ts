import { expect, type Page } from '@playwright/test'
import { addDays, formatWallClock, instantToWallClock } from '@/lib/wallclock'
import { withDatabase } from './database'
import { clearButton, copiedText, loginAsAdminRole, loginAsMember, newPageAs, pressAndAgree, uniqueTitle, waitReady } from './helpers'
import { test } from './test'
import { E2E_USERS } from './users'

const me = E2E_USERS.member.name

/** 表の1行。名前の欄がその人の行 */
const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
const total = (page: Page) => page.locator('tfoot')

/** 表をデータベースに直接用意する。entries は「名前: 金額」で、member を付けるとメンバー本人の行になる */
async function seedSheet(title: string, direction: 'collect' | 'pay', entries: { name: string; amount: number; member?: boolean }[]): Promise<string> {
  const { id } = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.member.email }, select: { id: true } })
    return prisma.feeSheet.create({ data: { title, direction, entries: { create: entries.map(({ member, ...entry }) => ({ ...entry, userId: member ? userId : null })) } }, select: { id: true } })
  })
  return `/fees/${id}`
}

test('管理者が予定から集金の表を作る → 本人のホームに出る → 「受け取った」で済みになり、消える', async ({ page, browser }) => {
  const title = uniqueTitle('集金する練習')
  const scheduleId = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.member.email }, select: { id: true } })
    const { id } = await prisma.activitySchedule.create({ data: { title, content: '', date: addDays(instantToWallClock(new Date()), -1), participants: { create: { userId, status: 'yes' } } }, select: { id: true } })
    return id
  })
  await loginAsAdminRole(page)
  await page.goto(`/activity-schedules/${scheduleId}`)
  await page.getByRole('link', { name: '参加する人から集金する' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '集金の表を作る' })).toBeVisible()
  await expect(page.getByLabel('題名')).toHaveValue(new RegExp(`${title}$`))
  // 参加と答えた人だけが選ばれている
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1)
  await expect(page.getByRole('checkbox', { name: me, exact: true })).toBeChecked()
  // 金額の欄は、選んだ人にだけ出る
  await expect(page.getByLabel(`${me} の金額`, { exact: true })).toBeVisible()
  await expect(page.getByLabel(`${E2E_USERS.admin.name} の金額`, { exact: true })).toBeHidden()

  await page.getByLabel('題名').fill(title)
  await page.getByLabel('金額', { exact: true }).fill('5000')
  await page.getByRole('radio', { name: '合計。人数で割る' }).check()
  await page.getByLabel('登録していない人').fill('山田\n鈴木 1000')
  await page.getByLabel('期限').fill('2099-01-31')
  await page.getByRole('button', { name: '作成する' }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(row(page, me)).toContainText('2,000円')
  await expect(row(page, '山田')).toContainText('2,000円')
  await expect(row(page, '鈴木')).toContainText('1,000円')
  await expect(total(page)).toContainText('残り 3名・5,000円')

  const member = await newPageAs(browser, 'member')
  await member.goto('/')
  const todo = member.getByRole('listitem').filter({ hasText: title })
  await expect(todo).toContainText('2,000円・期限 1月31日')
  await todo.getByRole('link').click()
  await expect(member.getByRole('heading', { level: 1, name: title })).toBeVisible()
  // 払う本人には、押すボタンも編集も出ない
  await expect(member.getByRole('button', { name: /受け取った/ })).toHaveCount(0)
  await expect(member.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: `${me} の2,000円を受け取った` }).click()
  await expect(row(page, me)).toContainText('支払い済み')
  await expect(row(page, me)).toContainText(E2E_USERS.admin.name)
  // 済んだ日は「12/31(木)」と短く書く（「12月31日(木)」だと、スマホでは日付の途中で折れる）
  await expect(row(page, me)).toContainText(formatWallClock(instantToWallClock(new Date()), 'slashDate'))
  await expect(row(page, me)).not.toContainText('日(')
  await expect(total(page)).toContainText('済み 2,000円 残り 2名・3,000円')
  await member.goto('/')
  await expect(member.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
  await expect(member.getByRole('listitem').filter({ hasText: title }).getByText('2,000円')).toHaveCount(0)
})

test('集金の表を作る画面で、予定と前回の人を選べる', async ({ page }) => {
  const title = uniqueTitle('選ぶ練習')
  await seedSheet(uniqueTitle('前回の表'), 'collect', [{ name: '前回の人', amount: 1000 }, { name: '前回の別の人', amount: 1000 }])
  await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.member.email }, select: { id: true } })
    await prisma.activitySchedule.create({ data: { title, content: '', date: instantToWallClock(new Date()), participants: { create: { userId, status: 'yes' } } } })
  })
  await loginAsAdminRole(page)
  await page.goto('/fees/new')
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await page.getByLabel('金額', { exact: true }).fill('1200')
  await page.getByRole('navigation', { name: '予定から作る' }).getByRole('link', { name: title }).click()
  await expect(page.getByLabel('題名')).toHaveValue(new RegExp(`${title}$`))
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(1)
  await expect(page.getByRole('checkbox', { name: me, exact: true })).toBeChecked()
  // 書いてあった金額は、消さない
  await expect(page.getByLabel('金額', { exact: true })).toHaveValue('1200')
  // ボタンに出る名前は、ほかの試しが作った表の人のことがある
  const again = page.getByRole('button', { name: /^前回の人を入れる/ })
  const names = (await again.innerText()).replace(/^.*?（|）$/g, '').split('、')
  const guests = page.getByLabel('登録していない人')
  await guests.fill('新しい人')
  await again.click()
  await expect(guests).toHaveValue(['新しい人', ...names].join('\n'))
  // もう書いた人は、2回入れない
  await again.click()
  await expect(guests).toHaveValue(['新しい人', ...names].join('\n'))
})

test('集金の表を作る画面で、選んだ人数が出て、「全員を選ぶ」「すべて外す」で一度に選べる', async ({ page }) => {
  await loginAsAdminRole(page)
  await page.goto('/fees/new')
  const [all, none] = [page.getByRole('button', { name: '全員を選ぶ' }), page.getByRole('button', { name: 'すべて外す' })]
  await waitReady(all)
  const people = await page.locator('input[name="member"]').count()
  const chosen = page.locator('input[name="member"]:checked')
  const note = page.getByText(/名を選択中/)
  // 頭から比べる（「0名」が「10名」にも当たらないように）
  const counted = (count: number) => new RegExp(`^${count}名を選択中`)
  await expect(note).toHaveText(counted(0))
  await all.click()
  await expect(chosen).toHaveCount(people)
  await expect(note).toHaveText(counted(people))
  // 1人外すと、数も減る
  await page.getByRole('checkbox', { name: me, exact: true }).uncheck()
  await expect(note).toHaveText(counted(people - 1))
  await none.click()
  await expect(chosen).toHaveCount(0)
  await expect(note).toHaveText(counted(0))
})

test('期限は、入っているときだけ「消す」が出て、押すと空になる。そのまま保存できる', async ({ page }) => {
  const path = await seedSheet(uniqueTitle('期限を消す集金'), 'collect', [{ name: '山田', amount: 1000 }])
  const id = path.split('/').pop()!
  await withDatabase((prisma) => prisma.feeSheet.update({ where: { id }, data: { deadline: addDays(instantToWallClock(new Date()), 5) } }))
  await loginAsAdminRole(page)
  await page.goto(path)
  await page.getByRole('link', { name: '編集', exact: true }).click()
  const [deadline, clear] = [page.getByLabel('期限'), clearButton(page, '期限')]
  await waitReady(clear)
  await clear.click()
  await expect(deadline).toHaveValue('')
  await expect(clear).toHaveCount(0)
  // 入れ直すと、また出る
  await deadline.fill('2099-01-31')
  await clear.click()
  await page.getByRole('button', { name: '更新する' }).click()
  await page.waitForURL(`**${path}`)
  await expect.poll(() => withDatabase((prisma) => prisma.feeSheet.findUnique({ where: { id }, select: { deadline: true } }))).toEqual({ deadline: null })
})

test('管理者が直している間に、本人が「受け取った」を押しても、管理者の保存は通る。済んだ行は、そのまま残る', async ({ page, browser }) => {
  const title = uniqueTitle('直している間の受け取り')
  const path = await seedSheet(title, 'pay', [{ name: me, amount: 5000, member: true }, { name: '山田', amount: 5000 }])
  await loginAsAdminRole(page)
  await page.goto(`${path}/edit`)
  await page.getByLabel('題名').fill(`${title}（直した）`)
  await page.getByLabel('説明').fill('当日に渡します')

  const member = await newPageAs(browser, 'member')
  await member.goto(path)
  await member.getByRole('button', { name: `${me} の5,000円を受け取った` }).click()
  await expect(row(member, me)).toContainText('受け取り済み')
  await member.context().close()

  await page.getByRole('button', { name: '更新する' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `${title}（直した）` })).toBeVisible()
  await expect(page.getByText('当日に渡します')).toBeVisible()
  await expect(row(page, me)).toContainText('受け取り済み')
  await expect(row(page, '山田')).toContainText('未受け取り')
  await pressAndAgree(page.getByRole('button', { name: 'この表を削除' }))
  await page.waitForURL('**/fees')
})

test('直すときは、済んだ人がそのまま残る。割った金額は、直したときに勝手に変わらない', async ({ page }) => {
  const title = uniqueTitle('直す集金')
  const path = await seedSheet(title, 'collect', [{ name: me, amount: 1000, member: true }, { name: '山田', amount: 1000 }, { name: '鈴木', amount: 1500 }])
  await loginAsAdminRole(page)
  await page.goto(path)
  await page.getByRole('button', { name: `${me} の1,000円を受け取った` }).click()
  await expect(row(page, me)).toContainText('支払い済み')
  await page.getByRole('link', { name: '編集', exact: true }).click()
  await expect(page.getByLabel('登録していない人')).toHaveValue('山田\n鈴木 1500')
  // 済んだ人は、選ぶ欄に出さない
  await expect(page.getByRole('listitem').filter({ hasText: `${me} 1,000円` })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: me, exact: true })).toHaveCount(0)
  await page.getByLabel('金額', { exact: true }).fill('1,200')
  await page.getByLabel('登録していない人').fill('山田\n鈴木 1500\n佐々木')
  await page.getByRole('button', { name: '更新する' }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(row(page, me)).toContainText('1,000円')
  await expect(row(page, '山田')).toContainText('1,200円')
  await expect(row(page, '佐々木')).toContainText('1,200円')
  await expect(total(page)).toContainText('4,900円')

  // 押し間違えたら取り消せる
  await pressAndAgree(page.getByRole('button', { name: `${me} の支払い済みを取り消す` }))
  await expect(row(page, me)).toContainText('未払い')
  await pressAndAgree(page.getByRole('button', { name: 'この表を削除' }))
  await page.waitForURL('**/fees')
  await expect(page.getByRole('link', { name: title })).toHaveCount(0)
})

test('渡すお金は、受け取った本人が押す', async ({ page }) => {
  const title = uniqueTitle('懇親会の補助')
  await seedSheet(title, 'pay', [{ name: me, amount: 5000, member: true }, { name: '山田', amount: 5000 }])
  await loginAsMember(page)
  await page.goto('/')
  await expect(page.getByRole('listitem').filter({ hasText: title })).toContainText('5,000円')
  await page.goto('/fees')
  await expect(page.getByRole('listitem').filter({ hasText: title })).toContainText('自分は未受け取り 5,000円')

  await page.getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  // ほかの人の分は押せない
  await expect(page.getByRole('button', { name: /受け取った/ })).toHaveCount(1)
  await page.getByRole('button', { name: `${me} の5,000円を受け取った` }).click()
  await expect(row(page, me)).toContainText('受け取り済み')
  await expect(total(page)).toContainText('残り 1名・5,000円')
})

test('催促の文面には、見ている本人を入れない。本人しか残っていなければ、ボタンを出さない', async ({ page, browserName }) => {
  const [withOthers, onlySelf] = [uniqueTitle('催促の表'), uniqueTitle('本人だけの表')]
  const admin = E2E_USERS.admin.name
  const [first, second] = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
    const own = { name: admin, amount: 1000, userId }
    const make = (title: string, entries: { name: string; amount: number; userId?: string }[]) => prisma.feeSheet.create({ data: { title, direction: 'collect', entries: { create: entries } }, select: { id: true } })
    return [await make(withOthers, [own, { name: '外の人', amount: 1500 }]), await make(onlySelf, [own])]
  })
  await loginAsAdminRole(page)
  await page.goto(`/fees/${first.id}`)
  await expect(total(page)).toContainText('残り 2名')
  const text = await copiedText(page, page.getByRole('button', { name: '文面をコピー' }), browserName)
  expect(text).toContain('外の人さん 1,500円')
  expect(text).not.toContain(`${admin}さん`)

  await page.goto(`/fees/${second.id}`)
  await expect(total(page)).toContainText('残り 1名')
  await expect(page.getByRole('button', { name: '文面をコピー' })).toHaveCount(0)
})

test('入力の誤りは、理由を出して、入れた内容を残す', async ({ page }) => {
  await loginAsAdminRole(page)
  await page.goto('/fees/new')
  await page.getByLabel('題名').fill('誤りのある集金')
  await page.getByLabel('登録していない人').fill('山田\n山田')
  await page.getByRole('button', { name: '作成する' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '「山田」が2人います' })).toBeVisible()
  await expect(page.getByLabel('題名')).toHaveValue('誤りのある集金')
  await page.getByLabel('登録していない人').fill('山田')
  await page.getByRole('button', { name: '作成する' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '金額を入力してください' })).toBeVisible()
  await expect(page.getByLabel('登録していない人')).toHaveValue('山田')
})
