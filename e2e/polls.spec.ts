import { expect, test, type Page } from '@playwright/test'
import { acceptDialogs, loginAsMember, loginAsMember2, newPageAs, uniqueTitle } from './helpers'
import { E2E_USERS } from './users'

/** 日程調整を作って、その個別ページまで進む */
async function createPoll(page: Page, title: string): Promise<string> {
  await page.goto('/polls/new')
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('候補 1').fill('2031-02-07T19:00')
  await page.getByRole('button', { name: '1週間後の同じ時刻を追加' }).click()
  await expect(page.getByLabel('候補 2')).toHaveValue('2031-02-14T19:00')
  await page.getByLabel('場所').fill('スタジオ梅田')
  await page.getByLabel('説明').fill('新曲を合わせます')
  await page.getByRole('button', { name: '日程調整を始める' }).click()
  await page.waitForURL(/\/polls\/c[a-z0-9]{20,}$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  return page.url()
}

/** 候補ごとに ○△× を選んで回答する。marks は候補の並び順 */
async function answer(page: Page, pollUrl: string, marks: ('yes' | 'maybe' | 'no')[], comment = ''): Promise<void> {
  await page.goto(pollUrl)
  const rows = page.locator('form table.grid-table tbody tr')
  for (const [index, mark] of marks.entries()) {
    await rows.nth(index).locator(`label.${mark}`).click()
  }
  if (comment) await page.getByLabel(/ひとこと/).fill(comment)
  await page.getByRole('button', { name: /^(回答する|回答を更新する)$/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '回答を保存しました' })).toBeVisible()
}

test.describe('日程調整', () => {
  test('メンバーが作成 → みんなが回答 → 作成者が確定すると、予定と出欠が自動でできる', async ({ page, browser }) => {
    const title = uniqueTitle('日程調整')
    await loginAsMember(page)
    const pollUrl = await createPoll(page, title)

    // 作成者: 1つ目 ×、2つ目 ○
    await answer(page, pollUrl, ['no', 'yes'])
    // 別のメンバー: 1つ目 ○、2つ目 △
    const other = await newPageAs(browser, 'member2')
    await answer(other, pollUrl, ['yes', 'maybe'], '20時から参加します')
    // 管理者: 2つ目だけ ×
    const admin = await newPageAs(browser, 'admin')
    await answer(admin, pollUrl, ['yes', 'no'])

    // みんなの回答が集計されている
    await page.goto(pollUrl)
    const results = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'みんなの回答' }) }).last()
    await expect(results).toContainText('20時から参加します')
    await expect(page.getByText('まだ答えていない人')).toBeVisible()

    // 作成者が、2つ目の候補で確定する
    await page.getByRole('link', { name: /2月14日.*に決める/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: '日程を決める' })).toBeVisible()
    await expect(page.getByLabel('予定の題名')).toHaveValue(title)
    await page.getByRole('button', { name: 'この日程で予定を作る' }).click()

    // 予定ができ、回答が出欠として入っている
    await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.getByText('2031年2月14日(金) 19:00').first()).toBeVisible()
    const attendance = page.locator('table').filter({ hasText: '未回答' })
    await expect(attendance.getByRole('row').filter({ hasText: '○ 参加' })).toContainText(E2E_USERS.member.name)
    await expect(attendance.getByRole('row').filter({ hasText: '△ 未定' })).toContainText(E2E_USERS.member2.name)
    await expect(attendance.getByRole('row').filter({ hasText: '× 不参加' })).toContainText(E2E_USERS.admin.name)
    const scheduleUrl = page.url()

    // 日程調整は「決定」になり、回答の欄は出ない
    await page.goto(pollUrl)
    await expect(page.getByText(/2031年2月14日\(金\) 19:00 に決まりました/)).toBeVisible()
    await expect(page.getByRole('button', { name: /^(回答する|回答を更新する)$/ })).toHaveCount(0)
    await page.getByRole('link', { name: '予定を見る »' }).click()
    await expect(page).toHaveURL(scheduleUrl)

    // 一覧では「終わったもの」に入る
    await page.goto('/polls')
    const finished = page.locator('h2:has-text("終わったもの") ~ ul').first()
    await expect(finished.getByRole('link', { name: title })).toBeVisible()

    await other.context().close()
    await admin.context().close()
  })

  test('作った人でも管理者でもないメンバーには、確定・編集・中止の操作が出ない', async ({ page, browser }) => {
    const title = uniqueTitle('権限の確認')
    await loginAsMember(page)
    const pollUrl = await createPoll(page, title)
    await expect(page.getByRole('link', { name: '編集', exact: true })).toBeVisible()

    const other = await newPageAs(browser, 'member2')
    await other.goto(pollUrl)
    await expect(other.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(other.getByRole('link', { name: /に決める$/ })).toHaveCount(0)
    await expect(other.getByRole('link', { name: '編集', exact: true })).toHaveCount(0)
    await expect(other.getByRole('button', { name: '中止する' })).toHaveCount(0)
    // 確定のページを直接開いても、進めない
    const response = await other.goto(`${pollUrl}/decide`)
    expect(response?.status()).toBe(404)

    // 管理者には、ほかの人が作った日程調整でも操作が出る
    const admin = await newPageAs(browser, 'admin')
    await admin.goto(pollUrl)
    await expect(admin.getByRole('link', { name: /に決める$/ }).first()).toBeVisible()

    await other.context().close()
    await admin.context().close()
  })

  test('答え直すと回答が置き換わり、取り消すと未回答に戻る', async ({ page }) => {
    const title = uniqueTitle('答え直し')
    await loginAsMember2(page)
    const pollUrl = await createPoll(page, title)
    await answer(page, pollUrl, ['yes', 'yes'])
    await expect(page.getByRole('heading', { name: 'あなたの回答（変更できます）' })).toBeVisible()
    await answer(page, pollUrl, ['no', 'maybe'])

    await page.reload()
    const rows = page.locator('form table.grid-table tbody tr')
    await expect(rows.nth(0).getByRole('radio', { checked: true })).toHaveValue('no')
    await expect(rows.nth(1).getByRole('radio', { checked: true })).toHaveValue('maybe')

    acceptDialogs(page)
    await page.getByRole('button', { name: '回答を取り消す' }).click()
    await expect(page.getByRole('heading', { name: 'あなたの都合を答える' })).toBeVisible()
  })

  test('中止すると回答できなくなり、再開するとまた答えられる。削除もできる', async ({ page }) => {
    const title = uniqueTitle('中止と再開')
    await loginAsMember(page)
    const pollUrl = await createPoll(page, title)
    acceptDialogs(page)

    await page.getByRole('button', { name: '中止する' }).click()
    await expect(page.getByRole('button', { name: '受付を再開する' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^(回答する|回答を更新する)$/ })).toHaveCount(0)

    await page.getByRole('button', { name: '受付を再開する' }).click()
    await expect(page.getByRole('button', { name: '回答する', exact: true })).toBeVisible()

    await page.getByRole('button', { name: '削除', exact: true }).click()
    await page.waitForURL('/polls')
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
    const response = await page.goto(pollUrl)
    expect(response?.status()).toBe(404)
  })

  test('候補が空のままでは作れない', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/polls/new')
    await page.getByLabel('題名').fill(uniqueTitle('候補なし'))
    await page.getByRole('button', { name: '日程調整を始める' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '候補の日時を1つ以上入力してください' })).toBeVisible()
    await expect(page).toHaveURL('/polls/new')
  })
})
