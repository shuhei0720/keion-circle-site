import { expect, test, type Page } from '@playwright/test'
import { loginAsSiteAdmin } from './helpers'

/** 画面が横にはみ出していないか（スマホで、左右に動かさないと読めない状態になっていないか） */
async function expectNoSideScroll(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, `${label} が横に ${overflow}px はみ出している`).toBeLessThanOrEqual(0)
}

test.describe('スマホの幅での表示', () => {
  test.use({ viewport: { width: 375, height: 700 } })

  test('どの画面も、横にはみ出さない', async ({ page }) => {
    // いちばん多くの操作が出る、サイト管理者で確かめる
    await loginAsSiteAdmin(page)
    const paths = ['/', '/schedule', '/schedule?view=month', '/polls', '/polls/new', '/posts', '/posts/new', '/posts/drafts', '/activity-schedules/new', '/events/new', '/users', '/users/manage', '/backup', '/profile', '/assistant', '/terms', '/privacy']
    for (const path of paths) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }

    // 個別のページ（表や写真が入る）も確かめる
    for (const list of ['/polls', '/schedule', '/posts']) {
      await page.goto(list)
      const first = page.locator('main a[href^="/polls/c"], main a[href^="/activity-schedules/c"], main a[href^="/events/c"], main a[href^="/posts/c"]').first()
      // 見本は準備（global-setup.ts）が1件ずつ作る。リンクが無いまま、空振りで通さない
      await expect(first, `${list} に、個別ページへのリンクが無い`).toBeVisible()
      const href = await first.getAttribute('href')
      await page.goto(href!)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, href!)
    }
  })

  test('いちばん幅の狭いスマホでも、よく見る画面は横にはみ出さない', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await loginAsSiteAdmin(page)
    for (const path of ['/', '/schedule', '/posts', '/polls']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }
  })

  test('題名の帯の写真は、ログインしている人にだけ出る', async ({ page }) => {
    await page.goto('/auth/signin')
    await expect(page.locator('.site-header')).toBeVisible()
    await expect(page.locator('.header-photo')).toHaveCount(0)
    await loginAsSiteAdmin(page)
    await expect(page.locator('.header-photo img')).toBeVisible()
  })

  test('題名の帯の写真は、どの幅でも、演奏している全員が入る', async ({ page }) => {
    await loginAsSiteAdmin(page)
    for (const width of [320, 390, 600, 761, 820, 1024, 1280, 1359, 1360, 1920, 2560, 3440]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      const photo = page.locator('.header-photo img')
      await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
      // 左から・上から何割まで見えているか。寄りの写真は端まで、PC の写真は右端の人まで（84%）入っていればよい
      const { across, down, needed } = await photo.evaluate((img: HTMLImageElement) => {
        const scale = Math.max(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight)
        return { across: img.clientWidth / (img.naturalWidth * scale), down: img.clientHeight / (img.naturalHeight * scale), needed: img.currentSrc.includes('narrow') ? 0.98 : 0.84 }
      })
      expect(across, `幅 ${width}px の横`).toBeGreaterThanOrEqual(needed)
      expect(down, `幅 ${width}px の縦`).toBeGreaterThanOrEqual(0.98)
    }
  })

  test('ログイン前の画面も、横にはみ出さない', async ({ page }) => {
    for (const path of ['/', '/auth/signin', '/auth/signup', '/auth/forgot-password', '/posts']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }
  })
})
