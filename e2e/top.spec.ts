import { expect, type Locator, type Page } from '@playwright/test'
import { loginAsMember } from './helpers'
import { test } from './test'

const TITLES = ['日程調整', '予定と出欠', '曲の投票', '写真と動画', '集金', 'AIに頼む']

const clipOf = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^「${title}」の動画を`) })
const paused = (clip: Locator) => clip.locator('video').evaluate((video: HTMLVideoElement) => video.paused)
const expectMoving = (clip: Locator) => expect.poll(() => clip.locator('video').evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0)).toBe(true)
const center = (target: Locator) => target.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))

test.describe('ログインしていない人のトップ', () => {
  test('6つの機能の紹介と、登録とログインの入り口が出る。ログインすると、紹介は出ない', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 2, name: 'このサイトでできること' })).toBeVisible()
    for (const title of TITLES) {
      await expect(page.getByRole('heading', { level: 3, name: title, exact: true })).toBeVisible()
      await expect(clipOf(page, title)).toBeVisible()
    }
    await page.getByRole('link', { name: '準備の担当に入る' }).click()
    await expect(page).toHaveURL('/guide#own-tasks')
    await expect(page.locator('#own-tasks')).toBeInViewport()
    for (const [name, path] of [['新規登録', '/auth/signup'], ['ログイン', '/auth/signin']]) {
      await page.goto('/')
      await page.getByRole('main').getByRole('link', { name, exact: true }).click()
      await expect(page).toHaveURL(path)
    }

    await loginAsMember(page)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'このサイトでできること' })).toHaveCount(0)
  })

  test('動画は、画面に入ると動き、出ると止まる。見えていない動画は読み込まない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    // 頼んだ数ではなく、届いた数で見る。WebKit は、読まずにおく動画でも、ページを開いたときに「頼んだ」とだけ知らせる（返事の番号は 0）
    const loaded = new Set<string>()
    page.on('response', (response) => {
      const name = /\/guide-clips\/([\w-]+)\.(mp4|webm)/.exec(response.url())?.[1]
      if (name && response.status() > 0) loaded.add(name)
    })
    await page.goto('/')
    const poll = clipOf(page, '日程調整')
    await center(poll)
    await expectMoving(poll)
    expect([...loaded]).toEqual(['top-poll'])
    const fees = clipOf(page, '集金')
    await center(fees)
    await expectMoving(fees)
    await expect.poll(() => paused(poll)).toBe(true)
    // 自分で止めたものは、画面に入り直しても動かない
    await fees.click()
    await expect.poll(() => paused(fees)).toBe(true)
    await center(poll)
    await expectMoving(poll)
    await center(fees)
    await expect.poll(() => paused(poll)).toBe(true)
    expect(await paused(fees)).toBe(true)
  })

  test('「動きを減らす」設定では、押すまで動かない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const poll = clipOf(page, '日程調整')
    await center(poll)
    await expect(poll).toBeInViewport({ ratio: 0.7 })
    await expect(poll).toHaveAccessibleName('「日程調整」の動画を再生する')
    await poll.click()
    await expectMoving(poll)
  })

  test('どの幅でも、横にはみ出さない', async ({ page }) => {
    for (const width of [320, 375, 760, 761, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'このサイトでできること' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `幅 ${width}`).toBeLessThanOrEqual(width)
      // 左へのはみ出しは scrollWidth に出ない。サイドバーが残ると、紹介がその分だけ左へ出る
      await expect(page.getByRole('complementary', { name: 'サイドバー' })).toBeHidden()
      for (const part of [page.getByRole('heading', { level: 3, name: TITLES[0], exact: true }), clipOf(page, TITLES[0])]) {
        const box = (await part.boundingBox())!
        expect(box.x, `幅 ${width}`).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width, `幅 ${width}`).toBeLessThanOrEqual(width)
      }
    }
  })
})
