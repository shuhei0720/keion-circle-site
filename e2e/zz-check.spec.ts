import { expect } from '@playwright/test'
import { test } from './test'
import { loginAsAdminRole } from './helpers'

// 一時的な測り。写真の送信が「中身が空」で届くのは、どんなときかを見分ける。結果が出たら消す
type Way = { keep: boolean; whole?: boolean }

for (const { name, hold, gc, way, count } of [
  { name: '止めない', hold: null, gc: false, way: { keep: false }, count: 150 },
  { name: '止めずに、メモリをたくさん使う', hold: null, gc: false, way: { keep: false, whole: true }, count: 100 },
  { name: '止めて、そのまま流す', hold: 0, gc: false, way: { keep: false }, count: 100 },
  { name: '0.3秒止める', hold: 300, gc: false, way: { keep: false }, count: 20 },
  { name: '止めて、片付けさせる', hold: 300, gc: true, way: { keep: false }, count: 15 },
  { name: '止めて、片付けさせる（フォームを持っておく）', hold: 300, gc: true, way: { keep: true }, count: 15 },
] as { name: string; hold: number | null; gc: boolean; way: Way; count: number }[]) {
  test(`測り: ${name}`, async ({ page }) => {
    test.setTimeout(120_000)
    await loginAsAdminRole(page)
    await page.goto('/posts/new')
    if (hold !== null) {
      await page.route('**/api/media/images', async (route) => {
        if (gc) {
          await page.requestGC()
          await new Promise((resolve) => setTimeout(resolve, hold))
          await page.requestGC()
        } else if (hold > 0) await new Promise((resolve) => setTimeout(resolve, hold))
        await route.continue().catch(() => undefined)
      })
    }
    const result = await page.evaluate(
      async ({ way, count }) => {
        const answers: Record<string, number> = {}
        const kept: unknown[] = []
        const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 300 })
        canvas.getContext('2d')!.fillRect(0, 0, 200, 200)
        const send = async (blob: Blob) => {
          const form = new FormData()
          form.set('purpose', 'post')
          form.set('file', blob, 'photo.jpg')
          if (way.keep) kept.push(form)
          const response = await fetch('/api/media/images', { method: 'POST', body: form })
          const data = (await response.json().catch(() => null)) as { error?: string } | null
          return `${response.status} ${data?.error ?? ''}`
        }
        for (let i = 0; i < count; i += 1) {
          const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), 'image/jpeg', 0.85))
          const sending = send(blob)
          if (way.whole) for (let n = 0; n < 40; n += 1) new Array(100_000).fill(n)
          const answer = await sending
          answers[answer] = (answers[answer] ?? 0) + 1
        }
        return { answers, kept: kept.length }
      },
      { way, count }
    )
    console.log(`測り ${name}: ${JSON.stringify(result)}`)
  })
}

test('測り: 画面から写真を2枚（止めて、片付けさせる）', async ({ page }) => {
  test.setTimeout(120_000)
  await loginAsAdminRole(page)
  await page.route('**/api/media/images', async (route) => {
    await page.requestGC()
    await new Promise((resolve) => setTimeout(resolve, 300))
    await page.requestGC()
    await route.continue().catch(() => undefined)
  })
  let good = 0
  for (let i = 0; i < 5; i += 1) {
    await page.goto('/posts/new')
    await page.getByLabel(/^写真を選ぶ/).setInputFiles(['e2e/fixtures/photo.jpg', 'e2e/fixtures/photo.jpg'])
    await expect(page.getByText('写真を送信中…')).toBeVisible()
    await expect(page.getByText('写真を送信中…')).toHaveCount(0, { timeout: 30_000 })
    good += await page.getByRole('button', { name: /^写真 \d を外す$/ }).count()
    console.log('画面の知らせ:', await page.getByRole('alert').allInnerTexts())
    await page.evaluate(() => localStorage.clear())
  }
  console.log(`測り 画面: ${good} / 10 枚`)
})
