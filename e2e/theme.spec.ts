import { expect, test } from '@playwright/test'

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
})
