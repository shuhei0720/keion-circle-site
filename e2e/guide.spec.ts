import { expect, test, type Page } from '@playwright/test'
import { loginAsAdminRole, loginAsSiteAdmin } from './helpers'

/** 「出欠を答える」の動画。止まっているときと動いているときで、ボタンの名前が変わる */
function attendanceClip(page: Page) {
  return {
    clip: page.getByRole('button', { name: /^「出欠を答える」の動画を/ }),
    play: page.getByRole('button', { name: '「出欠を答える」の動画を再生する' }),
    stop: page.getByRole('button', { name: '「出欠を答える」の動画を止める' }),
  }
}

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

  test('曲の投票・準備・集金の動画も、読み込めて動く', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await loginAsAdminRole(page)
    await page.goto('/guide')
    for (const title of ['演奏する曲に投票する', '準備の担当を決める', 'お金を集める・渡す']) {
      await page.getByRole('button', { name: `「${title}」の動画を再生する`, exact: true }).click()
      const playing = page.getByRole('button', { name: `「${title}」の動画を止める`, exact: true })
      await expect.poll(() => playing.locator('img').last().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0 && img.src.includes('.gif'))).toBe(true)
    }
  })

  test('サイト管理者には、メンバーの管理も出る', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/guide')
    await expect(page.getByRole('heading', { name: 'メンバーを管理する' })).toBeAttached()
  })

  test('動画は画面に入ると動き、押すと止まり、もう一度押すと動く', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/guide')
    const { clip, play, stop } = attendanceClip(page)
    await expect(play).toBeAttached()
    await clip.scrollIntoViewIfNeeded()
    await expect(stop).toBeVisible()
    // 動画のファイルが読めている（枠だけになっていない）
    await expect.poll(() => clip.locator('img').last().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0 && img.src.includes('.gif'))).toBe(true)
    // 画面から出ると止まり、戻ると動く
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(play).toBeAttached()
    await clip.scrollIntoViewIfNeeded()
    await stop.click()
    await expect(play).toBeVisible()
    // 自分で止めたものは、画面に入り直しても動かない
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(clip).not.toBeInViewport()
    await clip.scrollIntoViewIfNeeded()
    await expect(clip).toBeInViewport({ ratio: 0.7 })
    await expect(play).toBeVisible()
    await play.click()
    await expect(stop).toBeVisible()
  })

  test('「動きを減らす」設定では、押すまで動かない。押したあとは、少し送っても止まらない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const { clip, play, stop } = attendanceClip(page)
    await clip.scrollIntoViewIfNeeded()
    await expect(clip).toBeInViewport({ ratio: 0.7 })
    await expect(play).toBeVisible()
    // 下の端だけが見えている所で押してから、全体が見える所まで戻る
    await clip.evaluate((element) => window.scrollBy(0, element.getBoundingClientRect().bottom - 120))
    await play.click({ position: { x: 20, y: (await clip.boundingBox())!.height - 20 } })
    await expect(stop).toBeVisible()
    await clip.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await expect(clip).toBeInViewport({ ratio: 0.7 })
    await expect(stop).toBeVisible()
  })
})
