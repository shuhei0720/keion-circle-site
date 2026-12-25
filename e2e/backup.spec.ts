import { expect, test } from '@playwright/test'
import { loginAsAdminRole, loginAsMember, loginAsSiteAdmin } from './helpers'

test.describe('バックアップ', () => {
  test('サイト管理者は、いますぐ保存して一覧で確かめられる', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.getByRole('link', { name: 'バックアップ' }).click()
    await expect(page.getByRole('heading', { name: 'バックアップ', level: 1 })).toBeVisible()
    await page.getByRole('button', { name: 'いますぐ保存' }).click()
    await expect(page.getByRole('status').filter({ hasText: '保存しました。' })).toBeVisible()
    await expect(page.getByText('最後に保存したのは')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: '手動' }).first()).toBeVisible()
  })

  test('管理者とメンバーには、画面もメニューも見せない', async ({ page, browser }) => {
    await loginAsAdminRole(page)
    await expect(page.getByRole('heading', { name: '管理メニュー' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'バックアップ' })).toHaveCount(0)
    expect((await page.goto('/backup'))?.status()).toBe(404)

    const member = await (await browser.newContext()).newPage()
    await loginAsMember(member)
    expect((await member.goto('/backup'))?.status()).toBe(404)
  })

  test('定時実行の受け口は、合い言葉が無ければ動かない', async ({ request }) => {
    expect((await request.get('/api/cron/backup')).status()).toBe(401)
    expect((await request.get('/api/cron/backup', { headers: { Authorization: 'Bearer wrong' } })).status()).toBe(401)
  })
})
