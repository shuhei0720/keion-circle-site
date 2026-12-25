import { expect, test } from '@playwright/test'
import { loginAsMember } from './helpers'
import { E2E_PASSWORD, E2E_SIGNUP_DOMAIN, E2E_USERS } from './users'

test.describe('未ログインの閲覧', () => {
  test('ホームと活動報告は、ログインしなくても見られる', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'ようこそ' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '新しい活動報告' })).toBeVisible()

    await page.goto('/posts')
    await expect(page.getByRole('heading', { level: 1, name: '活動報告' })).toBeVisible()
  })

  for (const path of ['/schedule', '/polls', '/users', '/profile', '/polls/new']) {
    test(`${path} は、ログイン画面へ送られる`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=/)
      await expect(page.getByRole('heading', { level: 1, name: 'ログイン' })).toBeVisible()
    })
  }
})

test.describe('ログイン', () => {
  test('ログインすると、見ようとしていたページに戻る', async ({ page }) => {
    await page.goto('/schedule')
    await expect(page).toHaveURL(/\/auth\/signin/)
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page).toHaveURL('/schedule')
    await expect(page.getByRole('heading', { level: 1, name: '予定' })).toBeVisible()
  })

  test('パスワードが違うと、ログインできない', async ({ page }) => {
    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード').fill('wrong-password')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'メールアドレスかパスワードが正しくありません' })).toBeVisible()
    await expect(page).toHaveURL(/\/auth\/signin/)
  })

  test('メールの確認が済んでいない人は、ログインできず、確認メールを送り直せる', async ({ page }) => {
    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.unverified.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'メールアドレスの確認がまだ終わっていません' })).toBeVisible()
    await page.getByRole('button', { name: '確認メールを送り直す' }).click()
    await expect(page.getByRole('status').filter({ hasText: '確認メールを送りました' })).toBeVisible()
  })

  test('ログアウトすると、メンバー用のページは見られなくなる', async ({ page }) => {
    await loginAsMember(page)
    await page.getByRole('button', { name: 'ログアウト' }).click()
    await expect(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ログイン' })).toBeVisible()
    await page.goto('/schedule')
    await expect(page).toHaveURL(/\/auth\/signin/)
  })

  test('ログイン済みでログイン画面を開くと、ホームへ送られる', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/auth/signin')
    await expect(page).toHaveURL('/')
  })
})

test.describe('新規登録', () => {
  test('登録すると、確認メールの案内が出る。確認が済むまではログインできない', async ({ page }) => {
    const email = `e2e-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${E2E_SIGNUP_DOMAIN}`
    await page.goto('/auth/signup')
    await page.getByLabel('名前').fill('E2E 登録テスト')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
    await page.getByLabel('パスワード', { exact: true }).fill('password123')
    await page.getByLabel('パスワード（確認）').fill('password123')
    await page.getByRole('button', { name: '登録する' }).click()
    await expect(page.getByRole('status').filter({ hasText: '確認メールを送りました' })).toBeVisible()

    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
    await page.getByLabel('パスワード').fill('password123')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'メールアドレスの確認がまだ終わっていません' })).toBeVisible()
  })

  test('確認用のパスワードが違うと、登録できない', async ({ page }) => {
    await page.goto('/auth/signup')
    await page.getByLabel('名前').fill('E2E 登録テスト')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(`e2e-mismatch${E2E_SIGNUP_DOMAIN}`)
    await page.getByLabel('パスワード', { exact: true }).fill('password123')
    await page.getByLabel('パスワード（確認）').fill('password124')
    await page.getByRole('button', { name: '登録する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'パスワード（確認）が一致しません' })).toBeVisible()
  })

  test('すでに登録されているメールアドレスでは、登録できない', async ({ page }) => {
    await page.goto('/auth/signup')
    await page.getByLabel('名前').fill('E2E 登録テスト')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード', { exact: true }).fill('password123')
    await page.getByLabel('パスワード（確認）').fill('password123')
    await page.getByRole('button', { name: '登録する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'すでに登録されています' })).toBeVisible()
  })
})

test.describe('パスワードの再設定', () => {
  test('メールアドレスを入れると、登録の有無にかかわらず同じ案内が出る', async ({ page }) => {
    for (const email of [E2E_USERS.member2.email, `nobody${E2E_SIGNUP_DOMAIN}`]) {
      await page.goto('/auth/forgot-password')
      await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
      await page.getByRole('button', { name: '再設定のメールを送る' }).click()
      await expect(page.getByRole('status').filter({ hasText: '登録されているメールアドレスであれば、再設定のメールを送りました' })).toBeVisible()
    }
  })

  test('でたらめなリンクでは、パスワードを設定する欄が出ない', async ({ page }) => {
    await page.goto(`/auth/reset-password?token=${'a'.repeat(64)}`)
    await expect(page.getByRole('alert').filter({ hasText: 'このリンクは無効か、期限が切れています' })).toBeVisible()
    await expect(page.getByLabel('新しいパスワード', { exact: true })).toHaveCount(0)
  })
})
