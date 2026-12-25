import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { acceptDialogs, loginAsAdminRole, uniqueTitle } from './helpers'

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

// 写真と動画の保存先は、ローカルの代役（node scripts/dev-storage.js）を使う
test.describe('写真と動画', () => {
  test('写真と動画を付けて公開できる。動画は押すまで読み込まず、報告を消すと保存先からも消える', async ({ page, browserName }) => {
    // 動画の変換を含むため、ほかのテストより時間がかかる
    test.setTimeout(120_000)
    const title = uniqueTitle('写真と動画')
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel('題名').fill(title)

    // 写真: 選ぶとすぐ送信され、小さな見本が出る
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(fixture('photo.jpg'))
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toBeVisible({ timeout: 30_000 })

    // 動画: 送信が終わるまで、保存のボタンは押せない
    await page.getByLabel(/^動画を選ぶ/).setInputFiles(fixture('clip.mp4'))
    await expect(page.getByText(/送信が終わりました/)).toBeVisible({ timeout: 90_000 })
    await expect(page.getByRole('button', { name: '公開する' })).toBeEnabled()
    await page.getByRole('button', { name: '公開する' }).click()
    await page.waitForURL(/\/posts\/c[a-z0-9]{20,}$/)
    const postUrl = page.url()

    // 写真は表示され、押すと元の写真が開く
    const photoLink = page.getByRole('link', { name: '写真 1 を開く' })
    await expect(photoLink.getByRole('img', { name: '写真 1' })).toBeVisible()
    const photoUrl = await photoLink.getAttribute('href')
    expect(photoUrl).toMatch(/\/event-reports\/.+\.jpg$/)
    expect((await page.request.get(photoUrl!)).status()).toBe(200)

    // 動画は、再生を押すまで読み込まない
    await expect(page.locator('video')).toHaveCount(0)
    await page.getByRole('button', { name: '動画 1を再生する' }).click()
    const video = page.locator('video')
    await expect(video).toHaveCount(1)
    const videoUrl = await video.getAttribute('src')
    expect(videoUrl).toMatch(/\/videos\/\d+-[0-9a-f]+\.mp4$/)
    const stored = await page.request.get(videoUrl!)
    expect(stored.status()).toBe(200)
    expect(stored.headers()['content-type']).toContain('video/mp4')
    if (browserName === 'chromium') {
      // 再生できる形で保存されている（長さが読める）
      await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.duration), { timeout: 15_000 }).toBeGreaterThan(1.5)
    }

    // 報告を消すと、写真と動画も保存先から消える（消し忘れが溜まらない）
    acceptDialogs(page)
    await page.getByRole('button', { name: 'この報告を削除' }).click()
    await page.waitForURL('/posts')
    expect((await page.goto(postUrl))?.status()).toBe(404)
    await expect.poll(async () => (await page.request.get(videoUrl!)).status(), { timeout: 15_000 }).toBe(404)
    await expect.poll(async () => (await page.request.get(photoUrl!)).status(), { timeout: 15_000 }).toBe(404)
  })

  test('写真でないファイルは断られる', async ({ page }) => {
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    await page.getByLabel(/^写真を選ぶ/).setInputFiles({ name: 'memo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('これは写真ではありません') })
    await expect(page.getByRole('alert').filter({ hasText: 'memo.jpg' })).toBeVisible()
    await expect(page.getByRole('button', { name: '写真 1 を外す' })).toHaveCount(0)
  })
})
