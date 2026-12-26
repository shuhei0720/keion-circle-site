import { expect, test } from '@playwright/test'
import { loginAsAdminRole } from './helpers'

test.describe('使い方のページ', () => {
  test('ログインしていない人も、フッターから開ける。管理者の操作は出ない', async ({ page }) => {
    await page.goto('/posts')
    await page.getByRole('contentinfo').getByRole('link', { name: '使い方' }).click()
    await expect(page.getByRole('heading', { name: '使い方', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '出欠を答える' })).toBeAttached()
    await expect(page.getByRole('heading', { name: '管理者の操作' })).toHaveCount(0)
  })

  test('管理者には管理者の操作も出て、目次から移れる', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.getByRole('link', { name: '使い方 »' }).click()
    await page.getByRole('navigation', { name: '目次' }).getByRole('link', { name: '活動報告を書く' }).click()
    await expect(page.getByRole('heading', { name: '活動報告を書く' })).toBeInViewport()
    // メンバーの管理は、サイト管理者だけ
    await expect(page.getByRole('heading', { name: 'メンバーを管理する' })).toHaveCount(0)
  })

  test('動画は画面に入ると動き、押すと止まり、もう一度押すと動く', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/guide')
    const clip = page.locator('#attendance .guide-clip')
    await expect(clip.locator('img')).toHaveCount(1)
    await clip.scrollIntoViewIfNeeded()
    const stop = page.getByRole('button', { name: '「出欠を答える」の動画を止める' })
    await expect(stop).toBeVisible()
    // 動画のファイルが読めている（枠だけになっていない）
    await expect.poll(() => clip.locator('img').nth(1).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    await stop.click()
    const play = page.getByRole('button', { name: '「出欠を答える」の動画を再生する' })
    await expect(play).toBeVisible()
    await play.click()
    await expect(stop).toBeVisible()
  })

  test('「動きを減らす」設定では、押すまで動かない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const play = page.getByRole('button', { name: '「出欠を答える」の動画を再生する' })
    await play.scrollIntoViewIfNeeded()
    await expect(play).toBeInViewport({ ratio: 0.7 })
    await expect(page.locator('#attendance .guide-clip img')).toHaveCount(1)
    await play.click()
    await expect(page.getByRole('button', { name: '「出欠を答える」の動画を止める' })).toBeVisible()
  })
})
