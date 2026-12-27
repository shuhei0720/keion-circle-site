import { fileURLToPath } from 'node:url'
import { expect, request, test } from '@playwright/test'
import { acceptDialogs, cutActions, loginAs, loginAsMember, loginAsNewMember, loginAsSiteAdmin } from './helpers'
import { E2E_SIGNUP_DOMAIN, E2E_USERS } from './users'

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

test.describe('マイページ', () => {
  test('名前・楽器・自己紹介を変えると、プロフィールに反映される', async ({ page }) => {
    await loginAs(page, 'profile')
    await page.goto('/profile')
    await page.getByLabel('自己紹介').fill('ベースを始めて3年です。\n好きなバンドは https://example.com/band です。')
    await page.getByRole('checkbox', { name: 'ベース', exact: true }).check()
    await page.getByRole('checkbox', { name: 'ドラム', exact: true }).check()
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByRole('status').filter({ hasText: '保存しました' })).toBeVisible()

    await page.getByRole('link', { name: /自分のプロフィール/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: E2E_USERS.profile.name })).toBeVisible()
    await expect(page.getByRole('row', { name: /楽器/ })).toContainText('ベース、ドラム')
    await expect(page.getByText('ベースを始めて3年です。')).toBeVisible()
    await expect(page.getByRole('link', { name: 'https://example.com/band' })).toBeVisible()

    // 名簿にも出る
    await page.goto('/users')
    await expect(page.getByRole('row').filter({ hasText: E2E_USERS.profile.name })).toContainText('ベース、ドラム')
  })

  test('予定をカレンダーに登録する URL は、ログインなしで読める。作り直すと、前の URL は使えない', async ({ page, browserName }) => {
    // URL を作り直すので、このテスト専用の利用者を作る
    await loginAsNewMember(page)
    await page.goto('/schedule')
    await page.getByRole('link', { name: 'スマホのカレンダーに入れる' }).click()
    // 横の枠にも、同じ名前の見出しがある
    await expect(page.getByRole('main').getByRole('heading', { name: 'カレンダー', exact: true })).toBeInViewport()
    const iphone = page.getByRole('link', { name: 'iPhone のカレンダーに登録' })
    const address = async () => (await iphone.getAttribute('href'))!
    const first = await address()
    expect(first).toMatch(/^webcal:\/\/[^/]+\/api\/schedule\/calendar\/[\w-]{43}\.ics$/)

    // クリップボードの許可を出して中身を読めるのは、Chromium だけ
    if (browserName === 'chromium') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.getByRole('button', { name: 'URL をコピー' }).click()
      await expect(page.getByRole('button', { name: 'コピーしました' })).toBeVisible()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first.replace(/^webcal:/, 'http:'))
    }

    // カレンダーアプリと同じように、ログインしていない状態で読む
    const anonymous = await request.newContext()
    const read = (url: string) => anonymous.get(url.replace(/^webcal:/, 'http:'))
    const feed = await read(first)
    expect(feed.status()).toBe(200)
    expect(feed.headers()['content-type']).toBe('text/calendar; charset=utf-8')
    expect(await feed.text()).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/)

    acceptDialogs(page)
    await page.getByRole('button', { name: 'URL を作り直す' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'URL を作り直しました' })).toBeVisible()
    await expect(iphone).not.toHaveAttribute('href', first)
    await expect(page.getByLabel('カレンダーの URL')).toHaveValue((await address()).replace(/^webcal:/, 'http:'))
    expect((await read(first)).status()).toBe(404)
    expect((await read(await address())).status()).toBe(200)
    await anonymous.dispose()

    // 返事だけが届かないと、作り直しが済んだか分からない。前の URL を使い続けないように知らせる
    await cutActions(page, '**/profile')
    await page.getByRole('button', { name: 'URL を作り直す' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'URL が変わっていることがあります。ページを読み込み直してください' })).toBeVisible()
  })

  test('アイコンの写真を変えて、消せる', async ({ page }) => {
    // やり直しのときも写真の無い状態から始められるように、このテスト専用の利用者を作る
    await loginAsNewMember(page)
    await page.goto('/profile')
    const remove = page.getByRole('button', { name: '写真を削除' })
    await page.getByLabel('写真を選ぶ').setInputFiles(fixture('photo.jpg'))
    await expect(remove).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('写真を変える')).toBeVisible()
    // 通信が切れても、エラー画面に変わらず、書きかけの自己紹介も残る
    await page.getByLabel('自己紹介').fill('書きかけ')
    await cutActions(page, '**/profile')
    const [notice] = await Promise.all([page.waitForEvent('dialog'), remove.click({ noWaitAfter: true })])
    expect(notice.message()).toContain('写真を削除できませんでした')
    await notice.accept()
    await expect(page.getByLabel('自己紹介')).toHaveValue('書きかけ')
    await page.unroute('**/profile')
    // 最後に消して、元の状態に戻す
    await remove.click()
    await expect(page.getByText('写真を選ぶ')).toBeVisible()
    await expect(remove).toHaveCount(0)
  })

  test('名前が絵文字で始まっていても、アイコンの文字が壊れず、画面のエラーも出ない', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const user = await loginAsNewMember(page)
    await page.goto('/profile')
    await page.getByLabel('名前').fill(`🎸${user.name}`)
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByText('保存しました')).toBeVisible()
    await page.goto('/users')
    await expect(page.getByRole('row').filter({ hasText: user.name }).locator('.avatar')).toHaveText('🎸')
    expect(errors).toEqual([])
  })

  test('名前を空にすると保存できない', async ({ page }) => {
    await loginAsMember(page)
    await page.goto('/profile')
    const name = page.getByLabel(/^名前/)
    await expect(name).toHaveValue(E2E_USERS.member.name)
    // ブラウザの必須チェックを通り抜けた場合（空白だけ）でも、サーバーが断る
    await name.fill('   ')
    await page.getByRole('button', { name: '保存する' }).click()
    await expect(page.getByRole('alert').filter({ hasText: '名前を入力してください' })).toBeVisible()
    await page.reload()
    await expect(page.getByLabel(/^名前/)).toHaveValue(E2E_USERS.member.name)
  })
})

test.describe('メンバーの管理（サイト管理者）', () => {
  test('役割とお知らせメールの設定を変えられる', async ({ page, browser }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/users/manage')
    const row = page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })
    const role = row.getByLabel('役割:')
    await expect(role).toHaveValue('member')

    // 選んだ時点で、保存する前から選択欄は変わって見える。保存の応答を待ってから確かめる
    const saved = () => page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/users/manage'))
    await role.selectOption('admin')
    await Promise.all([saved(), row.getByRole('button', { name: '変更', exact: true }).click()])
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByLabel('役割:')).toHaveValue('admin')
    await page.reload()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByLabel('役割:')).toHaveValue('admin')

    // 元に戻す
    const again = page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })
    await again.getByLabel('役割:').selectOption('member')
    await Promise.all([saved(), again.getByRole('button', { name: '変更', exact: true }).click()])
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByLabel('役割:')).toHaveValue('member')

    // 画面を動かすプログラムが届く前に押しても、返事が来る
    const slow = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })
    const early = await slow.newPage()
    await early.goto('/users/manage')
    const earlyRow = early.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })
    await earlyRow.getByRole('button', { name: 'オンにする' }).click()
    await expect(earlyRow).toContainText('お知らせメール: オン')
    await earlyRow.getByRole('button', { name: 'オフにする' }).click()
    await expect(earlyRow).toContainText('お知らせメール: オフ')
    await slow.close()

    // 役割の変更だけ通信が切れる。失敗の文は役割の欄に出て、このあとのお知らせメールの結果とは混ざらない
    await cutActions(page, '**/users/manage')
    await again.getByRole('button', { name: '変更', exact: true }).click()
    await expect(again.locator('form', { has: page.getByLabel('役割:') }).getByRole('alert')).toContainText('通信が切れて')
    await page.unroute('**/users/manage')

    // お知らせメール: オフ → オン → オフ
    await expect(again).toContainText('お知らせメール: オフ')
    await again.getByRole('button', { name: 'オンにする' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })).toContainText('お知らせメール: オン')
    await page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByRole('button', { name: 'オフにする' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })).toContainText('お知らせメール: オフ')
  })

  test('登録の途中の人は「メール未確認」と出て、削除できる', async ({ page, browser }) => {
    // 登録だけして、メールのリンクは開かない人を作る
    const email = `e2e-remove-${Date.now().toString(36)}${E2E_SIGNUP_DOMAIN}`
    const visitor = await (await browser.newContext()).newPage()
    await visitor.goto('/auth/signup')
    await visitor.getByLabel('名前').fill('E2E 削除される人')
    await visitor.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
    await visitor.getByRole('button', { name: '確認メールを送る' }).click()
    await expect(visitor.getByRole('status').filter({ hasText: '確認メールを送りました' })).toBeVisible()
    await visitor.context().close()

    await loginAsSiteAdmin(page)
    await page.goto('/users/manage')
    const row = page.getByRole('listitem').filter({ hasText: email })
    await expect(row).toContainText('メール未確認')
    acceptDialogs(page)
    await row.getByRole('button', { name: 'このユーザーを削除' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: email })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('listitem').filter({ hasText: email })).toHaveCount(0)
  })

  test('自分自身の役割の変更と削除は、操作が出ない', async ({ page }) => {
    await loginAsSiteAdmin(page)
    await page.goto('/users/manage')
    const self = page.getByRole('listitem').filter({ hasText: E2E_USERS.siteAdmin.email })
    await expect(self).toContainText('（自分）')
    await expect(self.getByLabel('役割:')).toHaveCount(0)
    await expect(self.getByRole('button', { name: 'このユーザーを削除' })).toHaveCount(0)
  })
})

test('スマホの幅で、マイページの保存の知らせが画面の中に出る', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  // プロフィールを保存するので、ほかのテストと共有しない利用者で試す
  await loginAsNewMember(page)
  await page.goto('/profile')
  await page.getByRole('button', { name: '保存する' }).last().click()
  await expect(page.getByText('保存しました。')).toBeInViewport()

  // エラーも同じ。空の名前はブラウザが止めるので、空白だけの名前で試す
  await page.getByLabel('名前').fill('　')
  await page.getByRole('button', { name: '保存する' }).last().click()
  await expect(page.getByRole('alert').filter({ hasText: '名前' })).toBeInViewport()
})

test('iPhone でアイコンの写真が届かなかったら、やり直し方が出る。1枚だけ選ぶ欄なので「追加」とは言わない', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
  const page = await context.newPage()
  await loginAsNewMember(page)
  await page.goto('/profile')
  await Promise.all([page.waitForEvent('filechooser'), page.getByText('写真を選ぶ').click()])
  await expect(page.getByText('が届くのを待っています')).toBeVisible()
  await page.getByLabel('写真を選ぶ').dispatchEvent('cancel')
  // カレンダーの案内にも「追加」があるので、写真の文だけを見る
  const retry = page.getByText('いまの操作では、写真は届いていません')
  await expect(retry).toContainText('右上の「✓」を押してください')
  await expect(retry).not.toContainText('「追加」')
  await context.close()
})

test('メンバーの一覧から、新しいメンバーへ登録の画面の URL を送れる', async ({ page, isMobile }) => {
  await loginAsMember(page)
  await page.goto('/users')
  const invite = page.getByRole('link', { name: 'LINE で招待', includeHidden: true })
  const text = new URL((await invite.getAttribute('href'))!).searchParams.get('text')!
  expect(text).toContain('/auth/signup?openExternalBrowser=1')
  // パソコン版の LINE では送る相手を選べないので、コピーだけを出す
  if (isMobile) await expect(invite).toBeVisible()
  else await expect(invite).toBeHidden()
  await expect(page.getByRole('button', { name: '招待の文面をコピー' })).toBeVisible()
})
