import { expect, test } from '@playwright/test'
import { loginAsAdminRole, loginAsMember, loginAsSiteAdmin } from './helpers'

const ADMIN_PAGES = ['/posts/new', '/posts/drafts', '/activity-schedules/new', '/events/new']

test.describe('メンバーの権限', () => {
  test('管理者用のメニューが出ず、管理者用のページを開いてもホームへ戻される', async ({ page }) => {
    await loginAsMember(page)
    await expect(page.getByRole('heading', { name: '管理メニュー' })).toHaveCount(0)
    await page.goto('/posts')
    await expect(page.getByRole('link', { name: '活動報告を書く' })).toHaveCount(0)
    await page.goto('/events')
    await expect(page.getByRole('heading', { level: 1, name: 'ライブ' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'ライブを登録する' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '曲の投票を作る' })).toHaveCount(0)
    await page.goto('/activity-schedules')
    await expect(page.getByRole('link', { name: '練習を登録する' })).toHaveCount(0)
    // 日程調整は、メンバーも作れる
    await expect(page.getByRole('link', { name: '日程調整から決める' })).toBeVisible()

    for (const path of ADMIN_PAGES) {
      await page.goto(path)
      await expect(page).toHaveURL('/')
    }
  })

  test('メンバーの管理のページは、存在しないものとして扱われる', async ({ page }) => {
    await loginAsMember(page)
    const response = await page.goto('/users/manage')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'ページが見つかりません' })).toBeVisible()
  })
})

test.describe('管理者（admin）の権限', () => {
  test('活動報告と予定を作るページを開ける', async ({ page }) => {
    await loginAsAdminRole(page)
    await expect(page.getByRole('heading', { name: '管理メニュー' })).toBeVisible()
    await page.goto('/posts/new')
    await expect(page.getByLabel('題名')).toBeVisible()
    await page.goto('/activity-schedules/new')
    await expect(page.getByLabel('日時')).toBeVisible()
  })

  test('メンバーの管理は使えない（サイト管理者だけ）', async ({ page }) => {
    await loginAsAdminRole(page)
    await expect(page.getByRole('link', { name: 'メンバーの管理' })).toHaveCount(0)
    const response = await page.goto('/users/manage')
    expect(response?.status()).toBe(404)
  })
})

test.describe('サイト管理者の権限', () => {
  test('メンバーの管理を開ける', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.getByRole('link', { name: 'メンバーの管理' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /^メンバーの管理/ })).toBeVisible()
    // メールアドレスは、この画面にだけ出る
    await expect(page.getByText('admin-role@example.com')).toBeVisible()
  })
})

test.describe('メールアドレスの扱い', () => {
  test('メンバーの名簿とプロフィールには、メールアドレスを出さない', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/users')
    await expect(page.getByRole('heading', { level: 1, name: /^メンバー/ })).toBeVisible()
    await expect(page.locator('main, body').first()).not.toContainText('@example.com')
    await page.getByRole('link', { name: '管理者テスト', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: '管理者テスト' })).toBeVisible()
    expect(await page.content()).not.toContain('admin-role@example.com')
  })
})
