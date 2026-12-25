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
    const paths = ['/', '/schedule', '/schedule?view=month', '/polls', '/polls/new', '/posts', '/posts/new', '/posts/drafts', '/activity-schedules/new', '/events/new', '/users', '/users/manage', '/profile', '/terms', '/privacy']
    for (const path of paths) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, path)
    }

    // 個別のページ（表や写真が入る）も確かめる
    for (const list of ['/polls', '/schedule', '/posts']) {
      await page.goto(list)
      const first = page.locator('main a[href^="/polls/c"], main a[href^="/activity-schedules/c"], main a[href^="/events/c"], main a[href^="/posts/c"]').first()
      // 初期データ（npm run dev:seed）に、日程調整・予定・活動報告が入っている前提。空振りで通さない
      await expect(first, `${list} に、個別ページへのリンクが無い`).toBeVisible()
      const href = await first.getAttribute('href')
      await page.goto(href!)
      await expect(page.locator('h1').first()).toBeVisible()
      await expectNoSideScroll(page, href!)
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
