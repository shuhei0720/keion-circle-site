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

  test('ログイン前のトップだけ、写真と題名の大きな帯が出る', async ({ page }) => {
    await page.goto('/')
    const photos = page.locator('.top-photos img')
    // ライブに出た10人が1枚ずつ。どの幅でも全員が画面の中に出る
    await expect(photos).toHaveCount(10)
    expect(new Set(await photos.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).src))).size).toBe(10)
    for (const width of [390, 1000, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      for (let i = 0; i < 10; i++) {
        await expect.poll(() => photos.nth(i).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
        const box = (await photos.nth(i).boundingBox())!
        expect(box.x + box.width / 2, `幅 ${width}px の${i + 1}枚目`).toBeGreaterThan(0)
        expect(box.x + box.width / 2, `幅 ${width}px の${i + 1}枚目`).toBeLessThan(width)
        expect(box.height, `幅 ${width}px の${i + 1}枚目の高さ`).toBeGreaterThan(90)
      }
    }
    await expect(page.locator('.site-header')).toHaveCount(0)

    // ほかのページへ移ると、いつもの帯に替わる。戻ると、また出る
    const top = page.locator('.top-header')
    await top.getByRole('link', { name: 'ログイン' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ログイン' })).toBeVisible()
    await expect(page.locator('.site-header')).toBeVisible()
    await expect(top).toHaveCount(0)
    await page.locator('.site-title').getByRole('link').click()
    await top.getByRole('link', { name: '新規登録' }).click()
    await expect(page.getByRole('heading', { level: 1, name: '新規登録' })).toBeVisible()

    await loginAsSiteAdmin(page)
    await page.goto('/')
    await expect(page.locator('.site-header')).toBeVisible()
    await expect(top).toHaveCount(0)
  })

  test('ログイン前のトップは、どの幅でも、題名とボタンが画面に収まる', async ({ page }) => {
    for (const [width, height] of [[320, 568], [390, 844], [667, 375], [760, 1000], [761, 1000], [1024, 768], [1280, 800], [1920, 1080], [3440, 1440]]) {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await expectNoSideScroll(page, `${width}px`)
      const top = page.locator('.top-header')
      for (const part of [top.getByRole('heading', { level: 1 }), top.getByRole('link', { name: 'ログイン' }), top.getByRole('link', { name: '新規登録' })]) {
        const { left, right, bottom, inner } = await part.evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const { left, right, bottom } = range.getBoundingClientRect()
          return { left, right, bottom, inner: element.scrollWidth <= element.clientWidth }
        })
        expect(left, `幅 ${width}px の左`).toBeGreaterThanOrEqual(0)
        expect(right, `幅 ${width}px の右`).toBeLessThanOrEqual(width)
        expect(bottom, `幅 ${width}px の下`).toBeLessThanOrEqual(height)
        expect(inner, `幅 ${width}px で文字が枠からはみ出す`).toBe(true)
      }
    }
  })

  test('ログイン前に、ほかのページから「ホーム」を押すと、帯の上端から見える', async ({ page }) => {
    // 背の低い画面（スマホの横向き）と、途中まで読んだところ。活動報告が1件も無くても長いページで試す
    for (const [width, height, scrolled] of [[844, 340, 0], [1366, 625, 400]]) {
      await page.setViewportSize({ width, height })
      await page.goto('/terms')
      await page.evaluate((y) => window.scrollTo(0, y), scrolled)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled)
      await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' }).click()
      await expect(page.locator('.top-header')).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.scrollY), { message: `${width}x${height}` }).toBe(0)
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
