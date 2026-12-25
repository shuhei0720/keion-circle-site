import { expect, test, type Page } from '@playwright/test'
import { acceptDialogs, loginAsAdminRole, newPageAs, uniqueTitle } from './helpers'
import { E2E_USERS } from './users'

/** 管理者として活動の予定を登録し、個別ページまで進む */
async function createActivity(page: Page, title: string, date: string): Promise<string> {
  await page.goto('/activity-schedules/new')
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('日時').fill(date)
  await page.getByLabel('場所', { exact: true }).fill('スタジオ難波')
  await page.getByLabel('内容').fill('集合は10分前です')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  return page.url()
}

test.describe('予定と出欠', () => {
  test('管理者が登録した予定に、メンバーが一覧から出欠を答えられる', async ({ page, browser }) => {
    const title = uniqueTitle('定期練習')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-03-08T19:00')

    const member = await newPageAs(browser, 'member')
    await member.goto('/schedule?month=2031-03')
    const row = member.getByRole('listitem').filter({ hasText: title })
    await expect(row).toContainText('3月8日(土) 19:00')
    const buttons = row.getByRole('group', { name: `${title}の出欠` })

    await buttons.getByRole('button', { name: '参加', exact: false }).first().click()
    await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/参加/)
    await expect(row).toContainText('○ 1')

    // 答え直すと、置き換わる
    await buttons.getByRole('button', { name: /不参加/ }).click()
    await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/不参加/)
    await expect(row).toContainText('○ 0')
    await expect(row).toContainText('× 1')

    // 管理者の画面の出欠表に反映されている
    await page.goto(scheduleUrl)
    const attendance = page.locator('table').filter({ hasText: '未回答' })
    await expect(attendance.getByRole('row').filter({ hasText: '× 不参加' })).toContainText(E2E_USERS.member.name)
    await member.context().close()
  })

  test('メンバーには、予定の編集と削除が出ない。管理者は編集・削除できる', async ({ page, browser }) => {
    const title = uniqueTitle('編集と削除')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-03-15T19:00')

    const member = await newPageAs(browser, 'member')
    await member.goto(scheduleUrl)
    await expect(member.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(member.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)
    await expect(member.getByRole('button', { name: 'この予定を削除' })).toHaveCount(0)
    await member.goto(`${scheduleUrl}/edit`)
    await expect(member).toHaveURL('/')
    await member.context().close()

    await page.getByRole('link', { name: '編集', exact: true }).click()
    await page.getByLabel('題名').fill(`${title} 改`)
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `${title} 改` })).toBeVisible()

    acceptDialogs(page)
    await page.getByRole('button', { name: 'この予定を削除' }).click()
    await page.waitForURL('/schedule')
    const response = await page.goto(scheduleUrl)
    expect(response?.status()).toBe(404)
  })

  test('コメントを書ける。消せるのは本人と管理者だけ', async ({ page, browser }) => {
    const title = uniqueTitle('コメント')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-03-22T19:00')

    const member = await newPageAs(browser, 'member')
    await member.goto(scheduleUrl)
    await member.getByLabel('コメントを書く').fill('少し遅れます')
    await member.getByRole('button', { name: 'コメントする' }).click()
    await expect(member.getByRole('heading', { name: 'コメント (1)' })).toBeVisible()
    await expect(member.getByText('少し遅れます')).toBeVisible()

    const other = await newPageAs(browser, 'member2')
    await other.goto(scheduleUrl)
    await expect(other.getByText('少し遅れます')).toBeVisible()
    await expect(other.getByRole('button', { name: /のコメントを削除$/ })).toHaveCount(0)
    await other.context().close()

    acceptDialogs(member)
    await member.getByRole('button', { name: `${E2E_USERS.member.name}のコメントを削除` }).click()
    await expect(member.getByRole('heading', { name: 'コメント (0)' })).toBeVisible()
    await member.context().close()
  })
})

test.describe('開催後の活動報告', () => {
  test('終わった予定から、参加者を取り込んだ下書きができ、公開すると予定とつながる', async ({ page, browser }) => {
    const title = uniqueTitle('報告づくり')
    await loginAsAdminRole(page)
    const scheduleUrl = await createActivity(page, title, '2031-04-05T19:00')

    // メンバーが「参加」と答える
    const member = await newPageAs(browser, 'member')
    await member.goto(scheduleUrl)
    await member.getByRole('group', { name: `${title}の出欠` }).getByRole('button', { name: /^○/ }).click()
    await expect(member.getByRole('group', { name: `${title}の出欠` }).getByRole('button', { pressed: true })).toHaveText(/参加/)
    await member.context().close()

    // 予定を過去の日付に変える（開催が終わった状態にする）
    await page.goto(`${scheduleUrl}/edit`)
    await page.getByLabel('日時').fill('2026-11-07T19:00')
    await page.getByRole('button', { name: '更新する' }).click()
    await expect(page.getByText('2026年11月7日(土) 19:00').first()).toBeVisible()

    // 「報告を書く」から、内容が入った状態の作成画面が開く
    await page.getByRole('link', { name: /報告を書く/ }).first().click()
    await expect(page).toHaveURL(/\/activity-schedules\/c[a-z0-9]+\/report$/)
    await expect(page.getByLabel('題名')).toHaveValue(`11月7日 ${title} 活動報告`)
    await expect(page.getByLabel('本文')).toHaveValue(new RegExp(`参加: ${E2E_USERS.member.name}（1名）`))
    await expect(page.getByRole('checkbox', { name: E2E_USERS.member.name, exact: true })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: E2E_USERS.member2.name, exact: true })).not.toBeChecked()

    // まず下書きとして保存 → 予定の側は「下書きを仕上げる」になる
    await page.getByRole('button', { name: '下書きとして保存' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    await expect(page.getByText('この活動報告は下書きです')).toBeVisible()
    const postUrl = page.url()

    // 下書きは、未ログインの人には見えない
    const guest = await (await browser.newContext()).newPage()
    expect((await guest.goto(postUrl))?.status()).toBe(404)

    // 下書きがあるのに、もう一度「報告を書く」の画面を開いても、2つ目は書かせず、下書きの編集画面へ送る
    await page.goto(`${scheduleUrl}/report`)
    await expect(page).toHaveURL(`${postUrl}/edit`)
    await page.goto(postUrl)

    // 公開する
    await page.getByRole('link', { name: '編集して公開する' }).click()
    await page.getByRole('button', { name: '公開する' }).click()
    await page.waitForURL(postUrl)
    await expect(page.getByText('この活動報告は下書きです')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: `11月7日 ${title} 活動報告` })).toBeVisible()

    // 公開したあとに「報告を書く」の画面を開くと、公開した報告へ送る
    await page.goto(`${scheduleUrl}/report`)
    await expect(page).toHaveURL(postUrl)

    // 公開後は、未ログインでも読める。予定からも報告へたどれる
    expect((await guest.goto(postUrl))?.status()).toBe(200)
    await guest.context().close()
    await page.goto(scheduleUrl)
    await page.getByRole('link', { name: /活動報告を読む/ }).first().click()
    await expect(page).toHaveURL(postUrl)
  })
})
