import { expect, test, type Page } from '@playwright/test'
import { loginAsAdminRole, loginAsNewMember, uniqueTitle } from './helpers'

// AI は代役（scripts/dev-ai.js）が、決まった言い方に決まった動きを返す。ここで確かめるのは、画面と安全装置のほう。

const log = (page: Page) => page.getByRole('log', { name: 'やり取り' })
const confirmBox = (page: Page) => page.getByRole('region', { name: '実行する前の確認' })

async function ask(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox', { name: '頼みたいこと' }).fill(text)
  await page.getByRole('button', { name: '頼む', exact: true }).click()
}

async function open(page: Page): Promise<void> {
  await page.goto('/assistant')
  await expect(page.getByRole('heading', { level: 1, name: 'AIに頼む' })).toBeVisible()
}

test('ホームの入力欄から頼むと、そのまま答えが返る。答えの中のリンクで移動できる', async ({ page }) => {
  await loginAsNewMember(page)
  await page.getByRole('textbox', { name: 'AIに頼みたいこと' }).fill('こんにちは')
  await page.getByRole('button', { name: 'AIに頼む' }).click()
  await page.waitForURL('/assistant')
  await expect(log(page)).toContainText('お手伝いします')
  await log(page).getByRole('link', { name: '予定' }).click()
  await page.waitForURL('/schedule')
  // 戻っても、会話は残っている。頼んだことが、もう一度送られることはない
  await page.goBack()
  await expect(log(page).getByText('あなた: こんにちは')).toHaveCount(1)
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
  await loginAsNewMember(page)
  await open(page)
  await ask(page, '出欠を参加にして「E2E 見本の練習」')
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
  await page.getByRole('button', { name: 'ログアウト' }).click()
  await expect(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ログイン' })).toBeVisible()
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

test('答えを待つ間にほかの画面へ移っても、続きが届く', async ({ page }) => {
  await loginAsNewMember(page)
  await open(page)
  await ask(page, 'ゆっくり話して')
  await expect(page.getByText('ゆっくり話します。').first()).toBeVisible()
  const menu = page.getByRole('navigation', { name: 'メニュー' })
  await menu.getByRole('link', { name: '予定' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '予定' })).toBeVisible()
  await menu.getByRole('link', { name: 'AIに頼む' }).click()
  await expect(page.getByRole('button', { name: '中止' })).toBeHidden({ timeout: 30_000 })
  await expect(log(page).getByText('ゆっくり話します。')).toHaveCount(1)
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
})
