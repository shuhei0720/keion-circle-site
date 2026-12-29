import { readFileSync } from 'node:fs'
import { expect, type Locator, type Page } from '@playwright/test'
import type { Clip } from '@/features/guide/guide.logic'
import { loginAsAdminRole, loginAsSiteAdmin } from './helpers'
import { test } from './test'

const CLIPS: Record<string, Clip> = JSON.parse(readFileSync('src/features/guide/clips.json', 'utf8'))

/** どちらの形を読むかは、ブラウザで変わる */
const ATTENDANCE_VIDEO = /\/guide-clips\/attendance\.(mp4|webm)/

/** 「出欠を答える」の動画。止まっているときと動いているときで、ボタンの名前が変わる */
function attendanceClip(page: Page) {
  return {
    clip: page.getByRole('button', { name: /^「出欠を答える」の動画を/ }),
    bar: page.getByRole('slider', { name: '「出欠を答える」の動画の位置' }),
    play: page.getByRole('button', { name: '「出欠を答える」の動画を再生する' }),
    stop: page.getByRole('button', { name: '「出欠を答える」の動画を止める' }),
  }
}

/** バーは0.5秒ずつ動く。動画の長さは、撮り直すたびに変わる */
const onBar = (seconds: number) => String(Math.floor(seconds * 2) / 2)

/** 動画のファイルが読めて、進んでいる */
const expectMoving = (clip: Locator) => expect.poll(() => clip.locator('video').evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0)).toBe(true)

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
      await expectMoving(page.getByRole('button', { name: `「${title}」の動画を止める`, exact: true }))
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
    await expectMoving(clip)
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

  test('手順の時刻を押すと、その場面から動き、その手順に色が付く。バーでも場面を選べる', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const { clip, play, stop, bar } = attendanceClip(page)
    const topic = page.locator('#attendance')
    const now = topic.locator('.guide-steps [aria-current="step"]')
    const position = () => clip.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)
    // 動かすまでは、色を付けない
    await expect(now).toHaveCount(0)
    await topic.getByRole('button', { name: /の手順3を動画で見る/ }).click()
    await expect(clip).toBeInViewport({ ratio: 0.9 })
    await expectMoving(clip)
    // はじめから動いて、手順3まで進んだのではない（待つと区別が付かないので、1回だけ見る）
    expect(await position()).toBeGreaterThanOrEqual(CLIPS.attendance.steps[2].at)
    await expect(now).toContainText('題名を押すと')
    await stop.click()
    await expect(play).toBeVisible()
    // 止めたまま、途中とはじめへ動かす
    await bar.fill('2')
    await expect.poll(position).toBeCloseTo(2, 0)
    await expect(now).toContainText('のどれかを押すと')
    await bar.fill('0')
    await expect(now).toContainText('ホームの「やること」に')
    await expect(play).toBeVisible()
    await expect.poll(position).toBeLessThan(0.5)
  })

  test('読み込み中にバーを動かしても、動き続けて、最後に選んだ場面へ移る', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    let asked = 0
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(ATTENDANCE_VIDEO, async (route) => {
      asked += 1
      await held
      await route.continue()
    })
    await page.goto('/guide')
    const { clip, play, stop, bar } = attendanceClip(page)
    await play.click()
    await expect(stop).toBeVisible()
    await expect.poll(() => asked).toBe(1)
    for (const seconds of ['1', '2', '3']) await bar.fill(seconds)
    release()
    await expectMoving(clip)
    expect(await clip.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThanOrEqual(3)
    await stop.click()
    await expect(play).toBeVisible()
    await play.click()
    await expectMoving(clip)
  })

  test('動画が読めなければ「再生」の印に戻り、通信が戻ってから押すと動く', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route(ATTENDANCE_VIDEO, (route) => route.abort())
    await page.goto('/guide')
    const { clip, play, stop } = attendanceClip(page)
    const state = () => clip.locator('video').evaluate((video: HTMLVideoElement) => ({ paused: video.paused, unreadable: video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE }))
    await play.click()
    await expect.poll(state).toEqual({ paused: true, unreadable: true })
    await expect(play).toBeVisible()
    await page.unroute(ATTENDANCE_VIDEO)
    await play.click()
    await expect(stop).toBeVisible()
    await expectMoving(clip)
  })

  test('途中で読めなくなった動画は「再生」の印に戻り、手順の時刻を押すと読み直して、その場面から動く', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route(ATTENDANCE_VIDEO, async (route) => {
      const path = `public${new URL(route.request().url()).pathname}`
      const file = readFileSync(path)
      // 0 で埋めると、Firefox は読めた所だけをくり返し流して、エラーにしない
      await route.fulfill({ contentType: path.endsWith('mp4') ? 'video/mp4' : 'video/webm', body: file.fill(0xff, Math.floor(file.length / 4)) })
    })
    await page.goto('/guide')
    const { clip, play } = attendanceClip(page)
    const video = clip.locator('video')
    // 「再生」の印は動かす前にも出ているので、読めなくなって止まったことは、合図で待つ
    const stopped = video.evaluate((element) => new Promise<void>((resolve) => element.addEventListener('pause', () => resolve(), { once: true })))
    await play.click()
    await stopped
    await expect(play).toBeVisible()
    await page.unroute(ATTENDANCE_VIDEO)
    await page.locator('#attendance').getByRole('button', { name: /の手順3を動画で見る/ }).click()
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(CLIPS.attendance.steps[2].at + 0.3)
  })

  test('まだ動かしていない動画も、バーを動かすと、その場面の絵に変わる', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const { clip, play, bar } = attendanceClip(page)
    await bar.fill('5')
    await expect.poll(() => clip.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBe(5)
    await expect(bar).toHaveValue('5')
    await expect(play).toBeVisible()
  })

  test('止めたままバーを右の端へ動かすと、最後の場面で止まっている。動かしているときは、最後まで来るとはじめに戻る', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const { clip, play, stop, bar } = attendanceClip(page)
    const video = clip.locator('video')
    const end = CLIPS.attendance.seconds
    await bar.fill(onBar(end))
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => !element.seeking && element.currentTime)).toBeCloseTo(end, 0)
    await expect(play).toBeVisible()
    const movingFromStart = () => video.evaluate((element: HTMLVideoElement) => !element.paused && element.currentTime > 0.3 && element.currentTime < 5)
    await play.click()
    await expect.poll(movingFromStart).toBe(true)
    await bar.fill(onBar(end - 1))
    await expect.poll(movingFromStart).toBe(true)
    await expect(stop).toBeVisible()
  })

  test('端だけが見えている所で押した動画も、画面から出ると止まる', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const { clip, play } = attendanceClip(page)
    await clip.evaluate((element) => window.scrollBy({ top: element.getBoundingClientRect().bottom - 120, behavior: 'instant' }))
    await play.click({ position: { x: 20, y: (await clip.boundingBox())!.height - 20 } })
    await expectMoving(clip)
    await clip.evaluate((element) => window.scrollBy({ top: element.getBoundingClientRect().bottom + 200, behavior: 'instant' }))
    await expect(clip).not.toBeInViewport()
    await expect.poll(() => clip.locator('video').evaluate((video: HTMLVideoElement) => video.paused)).toBe(true)
  })

  test('スマホの幅では、いまの手順が動画の下に出る。手順が変わっても、下の項目が動かない', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/guide')
    const { bar, clip, stop } = attendanceClip(page)
    const topic = page.locator('#attendance')
    const caption = topic.locator('.guide-now')
    // 手順の時刻を押すと、動画・バー・いまの手順の文が、まとめて画面に入る
    await topic.getByRole('button', { name: /の手順3を動画で見る/ }).click()
    await expect(clip).toBeInViewport({ ratio: 1 })
    await expect(bar).toBeInViewport({ ratio: 1 })
    await expect(caption.getByText('題名を押すと')).toBeInViewport({ ratio: 1 })
    await stop.click()
    await bar.fill('0')
    await expect(caption.getByText('ホームの「やること」に')).toBeVisible()
    const before = (await topic.boundingBox())!.height
    await bar.fill(onBar(CLIPS.attendance.seconds))
    await expect(caption.getByText('題名を押すと')).toBeVisible()
    await expect(caption.getByText('ホームの「やること」に')).toBeHidden()
    expect((await topic.boundingBox())!.height).toBe(before)
  })
})
