import { expect } from '@playwright/test'
import { loginAsAdminRole, loginAsMember, loginAsSiteAdmin } from './helpers'
import { test } from './test'

test.describe('バックアップ', () => {
  test('サイト管理者は、今すぐ保存して一覧で確かめられる', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.getByRole('link', { name: 'バックアップ' }).click()
    await expect(page.getByRole('heading', { name: 'バックアップ', level: 1 })).toBeVisible()
    await page.getByRole('button', { name: '今すぐ保存' }).click()
    await expect(page.getByRole('status').filter({ hasText: '保存しました。' })).toBeVisible()
    await expect(page.getByText('最終保存')).toBeVisible()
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

  test('定時実行の受け口は、だれが何度呼んでも、1日1回しか保存しない。中身や名前も返さない', async ({ page, request }) => {
    const first = await request.get('/api/cron/backup')
    expect(first.status()).toBe(200)
    expect(Object.keys(await first.json())).toEqual(['saved'])
    expect(await (await request.get('/api/cron/backup')).json()).toEqual({ saved: false })

    await loginAsSiteAdmin(page)
    await page.goto('/backup')
    await expect(page.getByRole('row').filter({ hasText: '自動' }).first()).toBeVisible()
    await expect(page.getByText('自動バックアップが止まっています')).toHaveCount(0)
  })
})
