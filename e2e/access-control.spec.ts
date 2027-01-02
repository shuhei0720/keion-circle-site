import { expect } from '@playwright/test'
import { withDatabase } from './database'
import { loginAsAdminRole, loginAsMember, loginAsSiteAdmin, uniqueTitle } from './helpers'
import { test } from './test'
import { E2E_USERS } from './users'

const ADMIN_PAGES = ['/posts/new', '/posts/drafts', '/posts/videos', '/activity-schedules/new', '/events/new']

test.describe('メンバーの権限', () => {
  test('管理者用のメニューが出ず、管理者用のページを開いてもホームへ戻される', async ({ page }) => {
    await loginAsMember(page)
    await expect(page.getByRole('heading', { name: '管理メニュー' })).toHaveCount(0)
    await page.goto('/posts')
    await expect(page.getByRole('link', { name: '活動報告を書く' })).toHaveCount(0)
    await page.goto('/events')
    await expect(page.getByRole('heading', { level: 1, name: 'ライブ' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'ライブを登録する' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '曲の投票を作る' })).toHaveCount(0)
    await page.goto('/activity-schedules')
    await expect(page.getByRole('link', { name: '練習を登録する' })).toHaveCount(0)
    // 日程調整は、メンバーも作れる
    await expect(page.getByRole('link', { name: '日程調整から決める' })).toBeVisible()

    for (const path of ADMIN_PAGES) {
      await page.goto(path)
      await expect(page).toHaveURL('/')
    }
  })

  test('メンバーの管理のページは、存在しないものとして扱われる', async ({ page }) => {
    await loginAsMember(page)
    const response = await page.goto('/users/manage')
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1, name: 'ページが見つかりません' })).toBeVisible()
  })
})

test.describe('管理者（admin）の権限', () => {
  test('活動報告と予定を作るページを開ける', async ({ page }) => {
    await loginAsAdminRole(page)
    await expect(page.getByRole('heading', { name: '管理メニュー' })).toBeVisible()
    await page.goto('/posts/new')
    await expect(page.getByLabel('題名')).toBeVisible()
    await page.goto('/activity-schedules/new')
    await expect(page.getByLabel('日時')).toBeVisible()
  })

  test('メンバーの管理は使えない（サイト管理者だけ）', async ({ page }) => {
    await loginAsAdminRole(page)
    await expect(page.getByRole('link', { name: 'メンバーの管理' })).toHaveCount(0)
    const response = await page.goto('/users/manage')
    expect(response?.status()).toBe(404)
  })
})

test.describe('サイト管理者の権限', () => {
  test('メンバーの管理を開ける', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.getByRole('link', { name: 'メンバーの管理' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /^メンバーの管理/ })).toBeVisible()
    // メールアドレスは、この画面にだけ出る
    await expect(page.getByText('admin-role@example.com')).toBeVisible()
  })
})

test.describe('メールアドレスの扱い', () => {
  test('メンバーの名簿とプロフィールには、メールアドレスを出さない', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/users')
    await expect(page.getByRole('heading', { level: 1, name: /^メンバー/ })).toBeVisible()
    await expect(page.locator('main, body').first()).not.toContainText('@example.com')
    await page.getByRole('link', { name: '管理者テスト', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: '管理者テスト' })).toBeVisible()
    expect(await page.content()).not.toContain('admin-role@example.com')
  })
})

test('ほかのサイトに埋め込めない。画面・API・ファイルの返事に、埋め込みを断る設定が付く', async ({ page }) => {
  const check = async (path: string, status: number) => {
    const response = await page.request.get(path)
    expect(response.status(), path).toBe(status)
    expect(response.headers(), path).toMatchObject({ 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY' })
  }
  await check('/', 200)
  await loginAsMember(page)
  await check('/', 200)
  await check('/posts', 200)
  await check('/api/auth/session', 200)
  await check('/icon.svg', 200)
  // メンバーには「見つからない」と出る画面
  await check('/users/manage', 404)
})

test('活動報告と、ログインしていない人のトップは、検索に載せない。使い方とログインの画面は載せてよい', async ({ page }) => {
  const robots = async (path: string) => {
    const response = await page.request.get(path)
    expect(response.status(), path).toBe(200)
    return response.headers()['x-robots-tag']
  }
  // ほかのテストに消されない、自分の報告で確かめる
  const title = uniqueTitle('検索に載せない報告')
  const { id } = await withDatabase(async (prisma) => {
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })
    return prisma.post.create({ data: { title, content: '本文', status: 'published', youtubeUrls: [], videoUrls: [], images: [], userId }, select: { id: true } })
  })
  const post = `/posts/${id}`
  for (const path of ['/', '/posts', '/posts?page=1', post]) expect(await robots(path), path).toBe('noindex, nofollow, noimageindex')
  for (const path of ['/guide', '/auth/signin', '/privacy']) expect(await robots(path), path).toBeUndefined()
  // ログインなしで読めることは変わらない
  await page.goto(post)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
})
