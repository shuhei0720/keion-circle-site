import { expect } from '@playwright/test'
import { test } from './test'

test.describe('配色の切り替え', () => {
  test('紫の配色に切り替えられ、読み込み直しても覚えている。標準にも戻せる', async ({ page }) => {
    await page.goto('/auth/signin')
    const html = page.locator('html')
    const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)

    // はじめは標準（明るい配色）
    await expect(html).not.toHaveAttribute('data-theme', /.*/)
    const light = await background()

    await page.getByRole('button', { name: '紫の配色にする' }).click()
    await expect(html).toHaveAttribute('data-theme', 'purple')
    expect(await background()).not.toBe(light)

    // 読み込み直しても、別のページへ移っても、紫のまま
    await page.reload()
    await expect(html).toHaveAttribute('data-theme', 'purple')
    await page.goto('/terms')
    await expect(html).toHaveAttribute('data-theme', 'purple')

    await page.getByRole('button', { name: '明るい配色にする' }).click()
    await expect(html).not.toHaveAttribute('data-theme', /.*/)
    expect(await background()).toBe(light)
    await page.reload()
    await expect(html).not.toHaveAttribute('data-theme', /.*/)
    await expect(page.getByRole('button', { name: '紫の配色にする' })).toBeVisible()
  })

  test('React が画面を作り直して配色の印が外れても、描かれる前に付け直す', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('bold-theme', 'purple')
      // 画面の準備ができる直前に、作り直しと同じ状態（<html> から印が外れた状態）にする
      document.addEventListener('DOMContentLoaded', () => delete document.documentElement.dataset.theme)
    })
    await page.goto('/auth/signin')
    await expect(page.getByRole('button', { name: '明るい配色にする' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'purple')
  })
})
