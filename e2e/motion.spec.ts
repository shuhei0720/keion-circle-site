import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { loginAsAdminRole, newPageAs, uniqueTitle } from './helpers'

const PHOTO = fileURLToPath(new URL('./fixtures/photo.jpg', import.meta.url))

/** 写真を2枚付けた報告を公開して、そのページを開く */
async function openPostWithPhotos(page: Page): Promise<void> {
  await loginAsAdminRole(page)
  await page.goto('/posts/new')
  await page.getByLabel('題名').fill(uniqueTitle('写真を大きく見る'))
  for (const n of [1, 2]) {
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(PHOTO)
    await expect(page.getByRole('button', { name: `写真 ${n} を外す` })).toBeVisible({ timeout: 30_000 })
  }
  await page.getByRole('button', { name: '公開する' }).click()
  await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
}

// 「動きを減らす」設定の端末と、画面をなめらかにつなぐ機能の無いブラウザでは、別の道を通る。どちらでも同じように使えること
for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test.describe(`動きの設定: ${reducedMotion}`, () => {
    test.use({ contextOptions: { reducedMotion } })

    test('写真を押すと大きく開き、送って、閉じられる', async ({ page }) => {
      await openPostWithPhotos(page)
      const viewer = page.getByRole('dialog', { name: '写真' })
      await page.getByRole('link', { name: '写真 1 を開く' }).click()
      await expect(viewer).toBeVisible()
      await expect(viewer.getByText('1 / 2')).toBeVisible()
      await expect(viewer.getByRole('img', { name: '写真 1' })).toBeInViewport()

      await page.keyboard.press('ArrowRight')
      await expect(viewer.getByText('2 / 2')).toBeVisible()
      await expect(viewer.getByRole('img', { name: '写真 2' })).toBeInViewport()
      // 最後の写真では、それより先へは進まない
      await page.keyboard.press('ArrowRight')
      await expect(viewer.getByText('2 / 2')).toBeVisible()

      // 閉じると、いま見ていた写真に戻る
      await page.keyboard.press('Escape')
      await expect(viewer).toHaveCount(0)
      await expect(page.getByRole('link', { name: '写真 2 を開く' })).toBeFocused()

      // もう一度開いて、ボタンでも閉じられる
      await page.getByRole('link', { name: '写真 2 を開く' }).click()
      await expect(viewer.getByText('2 / 2')).toBeVisible()
      await viewer.getByRole('button', { name: '閉じる' }).click()
      await expect(viewer).toHaveCount(0)
    })

    test('メニューを押すと、着く前に印が動き、着いたら本文が出る', async ({ browser }) => {
      const member = await newPageAs(browser, 'member')
      await member.emulateMedia({ reducedMotion })
      await member.goto('/')
      // 行き先の応答を止めておき、待っている間の様子を見る
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      await member.route('**/users?_rsc=*', async (route) => {
        await held
        await route.continue()
      })
      const link = member.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'メンバー' })
      await link.click()
      await expect
        .poll(async () => {
          const [mark, target] = await Promise.all([member.locator('.nav-mark').boundingBox(), link.boundingBox()])
          return Math.round(Math.abs(mark!.x - target!.x))
        })
        .toBeLessThanOrEqual(1)
      expect(new URL(member.url()).pathname).toBe('/')
      release()
      await expect(member.getByRole('heading', { level: 1, name: /^メンバー/ })).toBeVisible()
      await expect(link).toHaveAttribute('aria-current', 'page')
    })
  })
}

test('出欠といいねは、押した瞬間に変わり、読み込み直しても残っている', async ({ page, browser }) => {
  const title = uniqueTitle('すぐに変わる')
  await loginAsAdminRole(page)
  await page.goto('/activity-schedules/new')
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('日時').fill('2031-05-10T19:00')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)

  const member = await newPageAs(browser, 'member')
  await member.goto(page.url())
  // 保存の応答を止めておく（画面が、応答を待たずに変わることを確かめる）
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await member.route('**/activity-schedules/*', async (route) => {
    if (route.request().method() === 'POST') await held
    await route.continue()
  })
  const buttons = member.getByRole('group', { name: `${title}の出欠` })
  await buttons.getByRole('button', { name: '△ 未定' }).click()
  await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/未定/)
  const attendance = member.locator('table').filter({ hasText: '未回答' })
  await expect(attendance).toContainText('△ 未定（0）')
  release()
  await expect(attendance).toContainText('△ 未定（1）')
  await member.reload()
  await expect(buttons.getByRole('button', { pressed: true })).toHaveText(/未定/)

  await member.goto('/posts')
  await member.locator('main .entry-title a').first().click()
  await member.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
  const like = member.getByRole('button', { name: /いいね/ })
  const before = await like.getAttribute('aria-pressed')
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true')
  // 保存が終わってから読み込み直す
  await member.waitForLoadState('networkidle')
  await member.reload()
  await expect(like).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true')
})

test('画面の準備が終わる前に押した「いいね」と出欠も、取りこぼさない', async ({ page, browser }) => {
  const title = uniqueTitle('準備の前に押す')
  await loginAsAdminRole(page)
  await page.goto('/activity-schedules/new')
  await page.getByLabel('題名').fill(title)
  await page.getByLabel('日時').fill('2031-06-14T19:00')
  await page.getByRole('button', { name: '登録する' }).click()
  await page.waitForURL(/\/activity-schedules\/c[a-z0-9]{20,}$/)

  const member = await newPageAs(browser, 'member')
  await member.goto('/posts')
  const post = await member.locator('main .entry-title a').first().getAttribute('href')
  // 通信の遅い端末のように、画面を動かすプログラムを遅れて届ける
  await member.route('**/_next/static/chunks/**/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })

  await member.goto(page.url(), { waitUntil: 'commit' })
  const buttons = member.getByRole('group', { name: `${title}の出欠` })
  await buttons.getByRole('button', { name: '○ 参加' }).click()
  await expect(member.locator('table').filter({ hasText: '未回答' })).toContainText('○ 参加（1）', { timeout: 15_000 })

  await member.goto(post!, { waitUntil: 'commit' })
  const like = member.getByRole('button', { name: /いいね/ })
  const before = await like.getAttribute('aria-pressed')
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true', { timeout: 15_000 })
})
