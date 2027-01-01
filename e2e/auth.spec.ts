import { expect } from '@playwright/test'
import { withDatabase } from './database'
import { loginAsMember, loginWith, logOut } from './helpers'
import { createLinkUser } from './temp-users'
import { test } from './test'
import { E2E_PASSWORD, E2E_SIGNUP_DOMAIN, E2E_USERS } from './users'

// 登録・再設定のメールには、接続元ごとに1日の上限がある。いくつものブラウザで流しても上限に達しないように、数え直す
test.beforeEach(async () => {
  await withDatabase((prisma) => prisma.rateLimit.deleteMany({ where: { key: { startsWith: 'mail-from:' } } }))
})

test.describe('未ログインの閲覧', () => {
  test('ホームと活動報告は、ログインしなくても見られる', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'BOLD 軽音' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '新しい活動報告' })).toBeVisible()

    await page.goto('/posts')
    await expect(page.getByRole('heading', { level: 1, name: '活動報告' })).toBeVisible()
  })

  for (const path of ['/activity-schedules', '/events', '/schedule', '/polls', '/songs', '/users', '/profile', '/start', '/polls/new', '/songs/new', '/fees', '/fees/new']) {
    test(`${path} は、ログイン画面へ送られる`, async ({ page }) => {
      await page.goto(path)
      await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=/)
      await expect(page.getByRole('heading', { level: 1, name: 'ログイン' })).toBeVisible()
    })
  }
})

test.describe('ログイン', () => {
  test('ログインすると、見ようとしていたページに戻る', async ({ page }) => {
    await page.goto('/activity-schedules')
    await expect(page).toHaveURL(/\/auth\/signin/)
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page).toHaveURL('/activity-schedules')
    await expect(page.getByRole('heading', { level: 1, name: '練習' })).toBeVisible()
  })

  test('パスワードが違うと、ログインできない', async ({ page }) => {
    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード').fill('wrong-password')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'メールアドレスかパスワードが正しくありません' })).toBeVisible()
    await expect(page).toHaveURL(/\/auth\/signin/)
  })

  test('登録の途中の人は、ログインできず、確認メールを送り直せる', async ({ page }) => {
    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.unverified.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: '登録が終わっていません' })).toBeVisible()
    await page.getByRole('button', { name: '確認メールを送り直す' }).click()
    await expect(page.getByRole('status').filter({ hasText: '確認メールを送りました' })).toBeVisible()
  })

  test('外部サイトへ戻す細工をした戻り先は、ホームに直される', async ({ page }) => {
    for (const callbackUrl of ['//evil.example/', '/%09/evil.example', '/.//evil.example', 'https://evil.example/']) {
      await page.goto(`/auth/signin?callbackUrl=${callbackUrl}`)
      // ログイン用と Google 用の、どちらのフォームの戻り先も直っている
      await expect(page.locator('input[name="callbackUrl"]')).toHaveCount(2)
      expect(await page.locator('input[name="callbackUrl"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))).toEqual(['/', '/'])
    }

    // 実際にログインしても、このサイトのホームに着く
    await page.goto('/auth/signin?callbackUrl=/%09/evil.example')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
  })

  test('LINE の中で開くと、Google のボタンの代わりに、ブラウザで開くリンクが出る', async ({ browser }) => {
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/15.10.0',
    })
    const page = await context.newPage()
    await page.goto('/polls')
    await expect(page.getByRole('heading', { level: 1, name: 'ログイン' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Google でログイン' })).toHaveCount(0)
    // 開き直しても、見ようとしていたページに着く
    await expect(page.getByRole('link', { name: 'ブラウザで開く' })).toHaveAttribute('href', /\/auth\/signin\?callbackUrl=%2Fpolls&openExternalBrowser=1$/)
    await page.goto('/auth/signup')
    await expect(page.getByRole('button', { name: 'Google で登録' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'ブラウザで開く' })).toBeVisible()
    // Google を使えないので、メールの欄は開いておく
    await expect(page.getByRole('textbox', { name: 'メールアドレス' })).toBeVisible()
    // ログインの画面でも、使えない Google よりメールアドレスを先に出す
    await page.goto('/auth/signin')
    const [mail, google] = [page.getByRole('heading', { name: 'メールアドレスでログイン' }), page.getByRole('heading', { name: 'Google アカウントでログイン' })]
    expect((await mail.boundingBox())!.y).toBeLessThan((await google.boundingBox())!.y)
    await context.close()
  })

  test('ログインの画面は、登録の画面と同じ並び（Google が先、メールアドレスがあと）', async ({ page }) => {
    await page.goto('/auth/signin')
    const [google, mail] = [page.getByRole('heading', { name: 'Google アカウントでログイン' }), page.getByRole('heading', { name: 'メールアドレスでログイン' })]
    expect((await google.boundingBox())!.y).toBeLessThan((await mail.boundingBox())!.y)
    // メールアドレスの欄は、見出しの下にある
    expect((await mail.boundingBox())!.y).toBeLessThan((await page.getByRole('textbox', { name: 'メールアドレス' }).boundingBox())!.y)
  })

  test('Google から戻れなかったときは、ログイン画面で知らせる', async ({ page }) => {
    await page.goto('/auth/signin')
    await expect(page.getByRole('button', { name: 'Google でログイン' })).toBeVisible()
    // 確認用の Cookie が無いまま戻ってきた。何も決めていないと、英語のエラー画面が出る
    await page.goto('/api/auth/callback/google?code=x&state=y')
    await expect(page).toHaveURL(/\/auth\/signin\?error=/)
    await expect(page.getByRole('alert').filter({ hasText: 'ログインできませんでした' })).toBeVisible()
  })

  test('ログアウトすると、メンバー用のページは見られなくなる', async ({ page }) => {
    await loginAsMember(page)
    await logOut(page)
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
  test('名前とメールアドレスで登録すると、確認メールの案内が出る。リンクを開くまではログインできない', async ({ page }) => {
    const email = `e2e-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${E2E_SIGNUP_DOMAIN}`
    await page.goto('/auth/signup')
    await page.getByText('メールアドレスで登録').click()
    await page.getByLabel('名前').fill('E2E 登録テスト')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
    await page.getByRole('button', { name: '確認メールを送る' }).click()
    await expect(page.getByRole('status').filter({ hasText: '確認メールを送りました' })).toBeVisible()

    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
    await page.getByLabel('パスワード').fill('password123')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: '登録が終わっていません' })).toBeVisible()
  })

  test('メールのリンクを開いてパスワードを決めると、登録が終わってログインした状態になる', async ({ page }) => {
    const user = await createLinkUser('verify')
    await page.goto(`/auth/verify-email?token=${user.token}`)
    await expect(page.getByRole('heading', { level: 1, name: '登録の完了' })).toBeVisible()

    // 端末がパスワードと一緒に保存できるように、メールアドレスの欄も置く
    await expect(page.getByLabel('メールアドレス')).toHaveValue(user.email)
    // 「表示」で、打った文字を確かめられる
    const password = page.getByLabel('パスワード', { exact: true })
    await password.fill('my-first-pass')
    await expect(password).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: '表示', exact: true }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await expect(password).toHaveValue('my-first-pass')
    await page.getByRole('button', { name: '登録を完了する' }).click()
    await expect(page).toHaveURL('/start')
    await expect(page.getByRole('heading', { level: 1, name: 'はじめの設定' })).toBeVisible()
    // 登録した本人としてログインしている（メニューの名前は、スマホの幅では出さない）
    await expect(page.getByText(`サイトに出る名前: ${user.name}`)).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: '名前・楽器・アイコンを入れる »' }).click()
    await expect(page.getByLabel('名前', { exact: true })).toHaveValue(user.name)

    // リンクは1回しか使えない
    await logOut(page)
    await page.goto(`/auth/verify-email?token=${user.token}`)
    await expect(page.getByRole('alert').filter({ hasText: 'リンクが無効か期限切れです' })).toBeVisible()

    // 決めたパスワードでログインできる
    await page.goto('/auth/signin')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(user.email)
    await page.getByLabel('パスワード').fill('my-first-pass')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
  })

  test('画面の準備が終わる前にボタンを押しても、登録と再設定ができる', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    const newcomer = await createLinkUser('verify')
    await page.goto(`/auth/verify-email?token=${newcomer.token}`)
    await page.getByLabel('パスワード', { exact: true }).fill('my-first-pass')
    await page.getByRole('button', { name: '登録を完了する' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'はじめの設定' })).toBeVisible()
    await context.clearCookies()

    const member = await createLinkUser('reset')
    await page.goto(`/auth/reset-password?token=${member.token}`)
    await page.getByLabel('新しいパスワード', { exact: true }).fill('renewed-pass-1')
    await page.getByRole('button', { name: 'パスワードを変更する' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'パスワードを変更しました' })).toBeVisible()
    await context.close()
  })

  test('登録した直後でも、YouTube にはサイトの住所が伝わる（伝わらないと再生を断られる）。リンクの値は渡さない', async ({ page }) => {
    const user = await createLinkUser('verify')
    await page.goto(`/auth/verify-email?token=${user.token}`)
    await page.getByLabel('パスワード', { exact: true }).fill('my-first-pass')
    await page.getByRole('button', { name: '登録を完了する' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'はじめの設定' })).toBeVisible()
    // 読み込み直していない画面から、外のサイトを開く
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }))
    const [request] = await Promise.all([
      page.waitForRequest('https://www.youtube-nocookie.com/**'),
      page.evaluate(() => {
        const frame = document.createElement('iframe')
        frame.src = 'https://www.youtube-nocookie.com/embed/x'
        document.body.append(frame)
      }),
    ])
    expect((await request.allHeaders()).referer).toBe(`${new URL(page.url()).origin}/`)
  })

  test('でたらめなリンクでは、パスワードを決める欄が出ない', async ({ page }) => {
    await page.goto(`/auth/verify-email?token=${'a'.repeat(64)}`)
    await expect(page.getByRole('alert').filter({ hasText: 'リンクが無効か期限切れです' })).toBeVisible()
    await expect(page.getByLabel('パスワード', { exact: true })).toHaveCount(0)
  })

  test('以前の確認メールのリンクを開いても、行き止まりにならない', async ({ page }) => {
    await page.goto(`/api/auth/verify-email?token=${'b'.repeat(64)}`)
    await expect(page).toHaveURL(/\/auth\/verify-email\?token=b{64}$/)
    await expect(page.getByRole('main').getByRole('link', { name: '新規登録' })).toBeVisible()
  })

  test('すでに登録されているメールアドレスでは、登録できない', async ({ page }) => {
    await page.goto('/auth/signup')
    await page.getByText('メールアドレスで登録').click()
    await page.getByLabel('名前').fill('E2E 登録テスト')
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(E2E_USERS.member.email)
    await page.getByRole('button', { name: '確認メールを送る' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '登録済みです' })).toBeVisible()
  })
})

test.describe('パスワードの再設定', () => {
  test('メールアドレスを入れると、登録の有無にかかわらず同じ案内が出る', async ({ page }) => {
    for (const email of [E2E_USERS.member2.email, `nobody${E2E_SIGNUP_DOMAIN}`]) {
      await page.goto('/auth/forgot-password')
      await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
      await page.getByRole('button', { name: '再設定のメールを送る' }).click()
      await expect(page.getByRole('status').filter({ hasText: '登録済みのメールアドレスであれば、再設定のメールが届きます' })).toBeVisible()
    }
  })

  test('でたらめなリンクでは、パスワードを設定する欄が出ない', async ({ page }) => {
    await page.goto(`/auth/reset-password?token=${'a'.repeat(64)}`)
    await expect(page.getByRole('alert').filter({ hasText: 'リンクが無効か期限切れです' })).toBeVisible()
    await expect(page.getByLabel('新しいパスワード', { exact: true })).toHaveCount(0)
  })

  test('パスワードを再設定すると、新しいパスワードでログインでき、前からのログインは切れる', async ({ page, browser }) => {
    const user = await createLinkUser('reset')
    // 別の端末で、前のパスワードのままログインしている
    const other = await (await browser.newContext()).newPage()
    await loginWith(other, user.email, E2E_PASSWORD)
    await other.goto('/activity-schedules')
    await expect(other.getByRole('heading', { level: 1, name: '練習' })).toBeVisible()

    await page.goto(`/auth/reset-password?token=${user.token}`)
    await page.getByLabel('新しいパスワード', { exact: true }).fill('renewed-pass-1')
    await page.getByRole('button', { name: 'パスワードを変更する' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'パスワードを変更しました' })).toBeVisible()

    // 前のパスワードでは入れず、新しいパスワードで入れる
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(user.email)
    await page.getByLabel('パスワード').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'メールアドレスかパスワードが正しくありません' })).toBeVisible()
    await page.getByRole('textbox', { name: 'メールアドレス' }).fill(user.email)
    await page.getByLabel('パスワード').fill('renewed-pass-1')
    await page.getByRole('button', { name: 'ログイン', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()

    // 前からログインしていた端末は、ログインし直しになる
    await other.goto('/activity-schedules')
    await expect(other).toHaveURL(/\/auth\/signin/)
    await other.context().close()
  })
})
