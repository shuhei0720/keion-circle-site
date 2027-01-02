import { fileURLToPath } from 'node:url'
import { expect, request, type Locator } from '@playwright/test'
import { withDatabase } from './database'
import { askBox, copiedText, cutActions, holdScripts, loginAs, loginAsMember, loginAsNewMember, loginAsSiteAdmin, pressAndAgree, pressByKey, waitReady } from './helpers'
import { createTempMember } from './temp-users'
import { test } from './test'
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
    const instruments = (row: Locator) => row.getByRole('img', { name: /^(ベース|ドラム)$/ })
    await expect(instruments(page.getByRole('row', { name: /楽器/ }))).toHaveCount(2)
    await expect(page.getByText('ベースを始めて3年です。')).toBeVisible()
    await expect(page.getByRole('link', { name: 'https://example.com/band' })).toBeVisible()

    // 名簿にも出る
    await page.goto('/users')
    await expect(instruments(page.getByRole('row').filter({ hasText: E2E_USERS.profile.name }))).toHaveCount(2)
  })

  test('一覧に無い楽器は、「その他」に名前を書く。1つ書くと次の欄が出て、いくつも書ける', async ({ page }) => {
    const { name, email } = await loginAsNewMember(page)
    await page.goto('/profile')
    const group = page.getByRole('group', { name: '演奏できる楽器' })
    const names = group.getByRole('textbox')
    const written = (number: number) => group.getByLabel(`その他の楽器の名前（${number}つめ）`)
    const other = group.getByRole('checkbox', { name: 'その他', exact: true })
    // 続けて保存すると、前の「保存しました」が残っている。返事が来るのを待ってから確かめる
    const save = async () => {
      await Promise.all([page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/profile')), page.getByRole('button', { name: '保存する' }).click()])
      await expect(page.getByRole('status').filter({ hasText: '保存しました' })).toBeVisible()
    }
    // 「その他」を選ぶまで、名前の欄は出ない
    await expect(names).toHaveCount(0)
    await other.check()
    await expect(names).toHaveCount(1)
    // 1つ書くと、次の欄が出る
    await written(1).fill('タンバリン')
    await expect(written(2)).toHaveAttribute('placeholder', 'ほかにもあれば')
    await written(2).fill('カズー')
    await expect(names).toHaveCount(3)
    await group.getByRole('checkbox', { name: 'ベース', exact: true }).check()
    // スマホの幅でも、欄が枠からも、画面からもはみ出さない
    await page.setViewportSize({ width: 390, height: 664 })
    // 幅を変えた直後は、メニューの印の置き直しが1コマ遅れる。落ち着くまで待つ
    await expect.poll(() => group.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    // 保存する前に画面が読み直されても、書いた名前が残る（スマホは、ほかのアプリへ移っている間に、画面を読み直すことがある）
    await page.reload()
    await expect(page.getByRole('status').filter({ hasText: '入力の続きです' })).toBeVisible()
    await expect(other).toBeChecked()
    await expect(written(1)).toHaveValue('タンバリン')
    await expect(written(2)).toHaveValue('カズー')
    await expect(names).toHaveCount(3)
    await expect(group.getByRole('checkbox', { name: 'ベース', exact: true })).toBeChecked()
    await save()

    // 開き直しても、書いた名前が入っていて、次の欄が空いている
    await page.reload()
    await expect(other).toBeChecked()
    await expect(written(1)).toHaveValue('タンバリン')
    await expect(written(2)).toHaveValue('カズー')
    await expect(written(3)).toHaveValue('')
    // 書けるのは5つまで。5つ書いたら、次の欄は出ない
    for (const [number, text] of [[3, '三'], [4, '四'], [5, '五']] as const) await written(number).fill(text)
    await expect(names).toHaveCount(5)
    // 消しても、打っている欄は消えない（消えると、スマホのキーボードが閉じる）
    await written(4).fill('')
    await written(5).fill('')
    await expect(written(5)).toBeFocused()
    // 一覧にある楽器の名前を書いたら、チェックのほうへ移る
    await written(3).fill('ドラム')
    await save()
    await expect(group.getByRole('checkbox', { name: 'ドラム', exact: true })).toBeChecked()
    await expect(names).toHaveCount(3)
    await expect(written(3)).toHaveValue('')

    // プロフィールと名簿に、書いた名前で出る
    const marks = async (row: Locator) => {
      await expect(row.getByRole('img', { name: 'タンバリン', exact: true })).toHaveText('🎵タンバリン')
      await expect(row.getByRole('img', { name: 'カズー', exact: true })).toHaveText('🎵カズー')
      await expect(row.getByRole('img', { name: 'その他', exact: true })).toHaveCount(0)
    }
    await page.getByRole('link', { name: /自分のプロフィール/ }).click()
    await marks(page.getByRole('row', { name: /楽器/ }))
    await page.goto('/users')
    await marks(page.getByRole('row').filter({ hasText: name }))

    // 「その他」のチェックを外すと、書いた名前も消える
    await page.goto('/profile')
    await other.uncheck()
    await expect(names).toHaveCount(0)
    await save()
    await page.reload()
    await expect(other).not.toBeChecked()
    await expect(group.getByRole('checkbox', { name: 'ドラム', exact: true })).toBeChecked()

    // もうチェックしてある楽器の名前を書いて保存すると、楽器は変わらない。チェックと名前の欄は、保存した形に戻る
    await other.check()
    await written(1).fill('ベース')
    await save()
    await expect(other).not.toBeChecked()
    await expect(names).toHaveCount(0)
    // 続けて書いた名前も、保存できる
    await other.check()
    await written(1).fill('マラカス')
    await save()
    await page.reload()
    await expect(written(1)).toHaveValue('マラカス')
    const saved = await withDatabase((prisma) => prisma.user.findUniqueOrThrow({ where: { email }, select: { instruments: true } }))
    expect(JSON.parse(String(saved.instruments))).toEqual(['ベース', 'ドラム', 'マラカス'])
  })

  test('遅い回線で、画面の準備が終わる前に「その他」を選んでも、楽器の名前を書いても、消えない', async ({ page }) => {
    const { email } = await loginAsNewMember(page)
    const group = page.getByRole('group', { name: '演奏できる楽器' })
    const other = group.getByRole('checkbox', { name: 'その他', exact: true })
    const written = (number: number) => group.getByLabel(`その他の楽器の名前（${number}つめ）`)
    const button = page.getByRole('button', { name: '保存する' })
    const saved = page.getByRole('status').filter({ hasText: '保存しました' })
    // 準備の前に「その他」を選ぶ。準備が終わると、名前の欄が出る
    const release = await holdScripts(page)
    await page.goto('/profile', { waitUntil: 'commit' })
    await other.check()
    await release(button)
    await written(1).fill('カズー')
    await button.click()
    await expect(saved).toBeVisible()

    // 名前の欄が出ている画面で、準備の前に2つめを書く。準備が終わっても消えず、次の欄が出る
    const releaseAgain = await holdScripts(page)
    await page.goto('/profile', { waitUntil: 'commit' })
    await written(2).fill('マラカス')
    await releaseAgain(button)
    await expect(written(2)).toHaveValue('マラカス')
    await expect(written(3)).toHaveValue('')
    await button.click()
    await expect(saved).toBeVisible()
    const now = await withDatabase((prisma) => prisma.user.findUniqueOrThrow({ where: { email }, select: { instruments: true } }))
    expect(JSON.parse(String(now.instruments))).toEqual(['カズー', 'マラカス'])
  })

  test('書きかけの楽器の名前は、ほかの端末で楽器を保存したあとは、続きに出さない', async ({ page }) => {
    const { email } = await loginAsNewMember(page)
    const saveElsewhere = (instruments: string[]) => withDatabase((prisma) => prisma.user.update({ where: { email }, data: { instruments: JSON.stringify(instruments) } }))
    await saveElsewhere(['タンバリン'])
    await page.goto('/profile')
    const group = page.getByRole('group', { name: '演奏できる楽器' })
    const written = (number: number) => group.getByLabel(`その他の楽器の名前（${number}つめ）`)
    const notice = page.getByRole('status').filter({ hasText: '入力の続きです' })
    const button = page.getByRole('button', { name: '保存する' })
    // 打って消しただけなら、続きにしない
    await waitReady(button)
    await written(2).fill('カ')
    await written(2).fill('')
    await page.reload()
    await waitReady(button)
    await expect(group.getByRole('textbox')).toHaveCount(2)
    await expect(notice).toHaveCount(0)

    // 書きかけのまま離れている間に、ほかの端末で楽器を足した。続きを入れると、そこで足した楽器が消える
    await written(2).fill('カズー')
    await saveElsewhere(['ベース', 'タンバリン', 'マラカス'])
    await page.reload()
    await waitReady(button)
    await expect(written(1)).toHaveValue('タンバリン')
    await expect(written(2)).toHaveValue('マラカス')
    await expect(written(3)).toHaveValue('')
    await expect(notice).toHaveCount(0)

    // 「その他」を外したまま離れた続きも、同じ（戻すと、ほかの端末で足した楽器まで消える）
    const other = group.getByRole('checkbox', { name: 'その他', exact: true })
    await other.uncheck()
    await saveElsewhere(['ベース', 'タンバリン', 'マラカス', 'シェイカー'])
    await page.reload()
    await waitReady(button)
    await expect(other).toBeChecked()
    await expect(written(3)).toHaveValue('シェイカー')
    await expect(notice).toHaveCount(0)
    // もとの名前が同じなら、「その他」を外した続きは戻る
    await other.uncheck()
    await page.reload()
    await expect(notice).toBeVisible()
    await expect(other).not.toBeChecked()
    await expect(group.getByRole('textbox')).toHaveCount(0)
    await other.check()
    await expect(written(3)).toHaveValue('シェイカー')
    await button.click()
    await expect(page.getByRole('status').filter({ hasText: '保存しました' })).toBeVisible()
    const saved = await withDatabase((prisma) => prisma.user.findUniqueOrThrow({ where: { email }, select: { instruments: true } }))
    expect(JSON.parse(String(saved.instruments))).toEqual(['ベース', 'タンバリン', 'マラカス', 'シェイカー'])
  })

  test('予定をカレンダーに登録する URL は、ログインなしで読める。作り直すと、前の URL は使えない', async ({ page, browserName }) => {
    // URL を作り直すので、このテスト専用の利用者を作る
    await loginAsNewMember(page)
    await page.goto('/activity-schedules')
    await page.getByRole('link', { name: 'スマホのカレンダーに入れる' }).click()
    // 横の枠にも、同じ名前の見出しがある
    await expect(page.getByRole('main').getByRole('heading', { name: 'カレンダー', exact: true })).toBeInViewport()
    const iphone = page.getByRole('link', { name: 'iPhone のカレンダーに登録' })
    const address = async () => (await iphone.getAttribute('href'))!
    const first = await address()
    expect(first).toMatch(/^webcal:\/\/[^/]+\/api\/schedule\/calendar\/[\w-]{43}\.ics$/)

    expect(await copiedText(page, page.getByRole('button', { name: 'URL をコピー' }), browserName)).toBe(first.replace(/^webcal:/, 'http:'))

    // カレンダーアプリと同じように、ログインしていない状態で読む
    const anonymous = await request.newContext()
    const read = (url: string) => anonymous.get(url.replace(/^webcal:/, 'http:'))
    const feed = await read(first)
    expect(feed.status()).toBe(200)
    expect(feed.headers()['content-type']).toBe('text/calendar; charset=utf-8')
    expect(await feed.text()).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/)
    await pressAndAgree(page.getByRole('button', { name: 'URL を作り直す' }))
    await expect(page.getByRole('status').filter({ hasText: 'URL を作り直しました' })).toBeVisible()
    await expect(iphone).not.toHaveAttribute('href', first)
    await expect(page.getByLabel('カレンダーの URL')).toHaveValue((await address()).replace(/^webcal:/, 'http:'))
    expect((await read(first)).status()).toBe(404)
    expect((await read(await address())).status()).toBe(200)
    await anonymous.dispose()

    // 返事だけが届かないと、作り直しが済んだか分からない。前の URL を使い続けないように知らせる
    await cutActions(page, '**/profile')
    await pressAndAgree(page.getByRole('button', { name: 'URL を作り直す' }))
    await expect(page.getByRole('alert').filter({ hasText: 'URL が変わっていることがあります。ページを読み込み直してください' })).toBeVisible()
  })

  test('アイコンの写真を変えて、消せる', async ({ page }) => {
    // やり直しのときも写真の無い状態から始められるように、このテスト専用の利用者を作る
    await loginAsNewMember(page)
    await page.goto('/profile')
    const remove = page.getByRole('button', { name: '写真を削除' })
    // 選ぶ欄そのものは隠してあるので、キーボードで移ったときは、ボタンに枠を出す
    await page.getByLabel('写真を選ぶ').focus()
    await expect(page.getByText('写真を選ぶ', { exact: true })).toHaveCSS('outline-style', 'solid')
    await page.getByLabel('写真を選ぶ').setInputFiles(fixture('photo.jpg'))
    await expect(remove).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('写真を変える')).toBeVisible()
    // 通信が切れても、エラー画面に変わらず、書きかけの自己紹介も残る
    await page.getByLabel('自己紹介').fill('書きかけ')
    await cutActions(page, '**/profile')
    await remove.click()
    await expect(askBox(page)).toContainText('写真を削除できませんでした')
    await pressByKey(askBox(page).getByRole('button', { name: '閉じる' }))
    await expect(page.getByLabel('自己紹介')).toHaveValue('書きかけ')
    await page.unroute('**/profile')
    // 最後に消して、元の状態に戻す
    await remove.click()
    await expect(page.getByText('写真を選ぶ')).toBeVisible()
    await expect(remove).toHaveCount(0)
  })

  test('名前が絵文字で始まっていても、アイコンの文字が壊れず、画面のエラーも出ない', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', ({ message }) => {
      // iPhone の Safari は、ページを移って途中でやめたリンクの先読みも、エラーとして知らせる
      if (!/_rsc=.* due to access control checks/.test(message)) errors.push(message)
    })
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
    // 読み直すと、入力の続きが出る。もとの名前は変わっていない
    await page.reload()
    await pressAndAgree(page.getByRole('button', { name: '元に戻す' }))
    await expect(name).toHaveValue(E2E_USERS.member.name)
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

    // 役割の変更だけ通信が切れる。失敗の文は役割の欄に出て、このあとのお知らせメールの結果とは混ざらない。選んだ役割と「未保存」は残る
    await cutActions(page, '**/users/manage')
    await again.getByLabel('役割:').selectOption('admin')
    await again.getByRole('button', { name: '変更', exact: true }).click()
    const roleForm = again.locator('form', { has: page.getByLabel('役割:') })
    await expect(roleForm.getByRole('alert')).toContainText('通信が切れて')
    await expect(roleForm.getByRole('status')).toHaveText('未保存')
    await expect(again.getByLabel('役割:')).toHaveValue('admin')
    await page.unroute('**/users/manage')

    // お知らせメール: オフ → オン → オフ
    await expect(again).toContainText('お知らせメール: オフ')
    await again.getByRole('button', { name: 'オンにする' }).click()
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })).toContainText('お知らせメール: オン')
    await pressByKey(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email }).getByRole('button', { name: 'オフにする' }))
    await expect(page.getByRole('listitem').filter({ hasText: E2E_USERS.roleTarget.email })).toContainText('お知らせメール: オフ')
  })

  test('登録の途中の人は「メール未確認」と出て、削除できる', async ({ page, browser }) => {
    // 登録だけして、メールのリンクは開かない人を作る
    const email = `e2e-remove-${Date.now().toString(36)}${E2E_SIGNUP_DOMAIN}`
    const visitor = await (await browser.newContext()).newPage()
    await visitor.goto('/auth/signup')
    await visitor.getByText('メールアドレスで登録').click()
    await visitor.getByLabel('名前').fill('E2E 削除される人')
    await visitor.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
    await visitor.getByRole('button', { name: '確認メールを送る' }).click()
    await expect(visitor.getByRole('status').filter({ hasText: '確認メールを送りました' })).toBeVisible()
    await visitor.context().close()

    await loginAsSiteAdmin(page)
    await page.goto('/users/manage')
    const row = page.getByRole('listitem').filter({ hasText: email })
    await expect(row).toContainText('メール未確認')
    await pressAndAgree(row.getByRole('button', { name: 'このユーザーを削除' }))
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

test('名前の長い人や、楽器の名前が長い人がいても、スマホの幅で、メンバーの一覧が枠に収まり、アイコンがつぶれない', async ({ page }) => {
  const user = await loginAsNewMember(page)
  // 名前は40文字、楽器の名前は20文字まで書ける
  const [name, instrument] = [`${user.name}${'ながいなまえ'.repeat(4)}`, 'あいうえおかきくけこさしすせそたちつてと']
  await withDatabase((prisma) => prisma.user.update({ where: { email: user.email }, data: { name, instruments: JSON.stringify(['ベース', instrument]) } }))
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto('/users')
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row.getByRole('img', { name: instrument, exact: true })).toBeVisible()
  // 表が枠より広くならない（楽器の名前は、列の中で折り返す）
  await expect.poll(() => row.evaluate((el) => el.closest('.table-scroll')!.scrollWidth <= el.closest('.table-scroll')!.clientWidth)).toBe(true)
  // 丸いアイコンは、正方形のまま
  const avatar = (await row.locator('.avatar').boundingBox())!
  expect(Math.abs(avatar.width - avatar.height)).toBeLessThan(1)
})

test('メンバーの一覧から、新しいメンバーを招待する文面をコピーできる', async ({ page, browserName }) => {
  await loginAsMember(page)
  await page.goto('/users')
  const copy = page.getByRole('button', { name: '招待の文面をコピー' })
  await expect(copy).toBeVisible()
  const text = await copiedText(page, copy, browserName)
  expect(text).toMatch(/登録はこちら\nhttps?:\/\/[^/]+\/auth\/signup$/)
  await expect(page.getByRole('img', { name: '登録の画面の QR コード' })).toBeVisible()
})

test('マイページで「その他」にチェックを入れると、名前の欄が「その他:」のうしろに出て、そのまま書ける', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsNewMember(page)
  await page.goto('/profile')
  const group = page.getByRole('group', { name: '演奏できる楽器' })
  const other = group.getByRole('checkbox', { name: 'その他', exact: true })
  await waitReady(other)
  await other.check()
  // チェックしたら、欄を押し直さなくても書ける
  const field = group.getByLabel('その他の楽器の名前（1つめ）')
  await expect(field).toBeFocused()
  await page.keyboard.type('タンバリン')
  await expect(field).toHaveValue('タンバリン')
  // 欄は「その他:」と同じ行に出る（スマホは2列なので、チェックと同じ並びに置くと、別の楽器の真下に回り、その楽器の名前の欄に見える）
  const [label, box] = [(await group.getByText('その他:', { exact: true }).boundingBox())!, (await field.boundingBox())!]
  expect(label.x + label.width).toBeLessThanOrEqual(box.x)
  expect(label.y + label.height).toBeGreaterThan(box.y)
  expect(label.y).toBeLessThan(box.y + box.height)
  // 読み込み直して出た欄には、勝手に移らない（画面が欄まで動いてしまう）
  await page.getByRole('button', { name: '保存する' }).last().click()
  await expect(page.getByText('保存しました。')).toBeVisible()
  await page.reload()
  await expect(field).toHaveValue('タンバリン')
  await expect(field).not.toBeFocused()
})

test('スマホの幅で、役割の札が付く人の名前は、途中で折れない（札のほうが次の行へ回る）', async ({ page }) => {
  // 姓と名の間に空白のある管理者。札と1行に入らないと、名前の空白で折れていた
  const admin = await createTempMember('admin')
  const name = `佐藤 健太郎${admin.name.slice(-4)}`
  await withDatabase((prisma) => prisma.user.update({ where: { email: admin.email }, data: { name } }))
  await page.setViewportSize({ width: 390, height: 664 })
  await loginAsNewMember(page)
  await page.goto('/users')
  const row = page.getByRole('row').filter({ hasText: name })
  const person = row.getByRole('link', { name, exact: true })
  const [link, tag] = [(await person.boundingBox())!, (await row.getByText('［管理者］').boundingBox())!]
  // 名前は1行（2行に折れると、高さが文字の大きさの3倍を超える）。札は、名前の下の行へ回っている
  expect(link.height / (await person.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)))).toBeLessThan(2.4)
  expect(tag.y).toBeGreaterThanOrEqual(link.y + link.height - 1)
})

test('メンバーの管理で、役割を選んだだけの間は「未保存」、「変更」を押すと「変更しました」と出る', async ({ page }) => {
  // 役割を変えるので、ほかのテストと共有しない利用者で試す
  const target = await createTempMember()
  await loginAsSiteAdmin(page)
  await page.goto('/users/manage')
  const row = page.getByRole('listitem').filter({ hasText: target.email })
  const [role, change] = [row.getByLabel('役割:'), row.getByRole('button', { name: '変更', exact: true })]
  const roleForm = row.locator('form', { has: page.getByLabel('役割:') })
  const note = roleForm.getByRole('status')
  /** 役割の変更の返事を、返した関数を呼ぶまで止める */
  const hold = async () => {
    let answer = () => {}
    const waiting = new Promise<void>((resolve) => (answer = resolve))
    await page.unroute('**/users/manage')
    await page.route('**/users/manage', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      const response = await route.fetch()
      await waiting
      await route.fulfill({ response })
    })
    return answer
  }
  await waitReady(change)
  await expect(note).toHaveText('')
  await role.selectOption('admin')
  await expect(note).toHaveText('未保存')
  // 元の役割に選び直すと、消える
  await role.selectOption('member')
  await expect(note).toHaveText('')
  await role.selectOption('admin')
  await change.click()
  await expect(note).toHaveText('変更しました')
  await expect(role).toHaveValue('admin')
  // そのまま、役割を変えずにもう一度「変更」を押すと、「変更しました」は消える
  await change.click()
  await expect(note).toHaveText('')
  await expect(change).toBeEnabled()
  await expect(note).toHaveText('')
  // ほかのサイト管理者が役割を戻したあとに、この行が出し直されたら、欄はいまの役割になり、「変更しました」も「未保存」も出ない
  await withDatabase((prisma) => prisma.user.update({ where: { email: target.email }, data: { role: 'member' } }))
  const mail = row.getByRole('button', { name: /^オ(ン|フ)にする$/ })
  const before = (await mail.textContent())!
  await mail.click()
  await expect(mail).not.toHaveText(before)
  await expect(role).toHaveValue('member')
  await expect(note).toHaveText('')
  // 役割を変えずに「変更」を押しても、「変更しました」とは出ない
  await change.click()
  await expect(change).toBeEnabled()
  await expect(note).toHaveText('')
  // 送っている間に選び直した分は、残らない。保存のあとは、欄がいまの役割に戻るので、「未保存」も残さない
  let answer = await hold()
  await change.click()
  await expect(roleForm.getByRole('button')).toBeDisabled()
  await role.selectOption('admin')
  await expect(note).toHaveText('未保存')
  answer()
  await expect(change).toBeEnabled()
  await expect(role).toHaveValue('member')
  await expect(note).toHaveText('')
  // 役割を変えたときも同じ。欄も知らせも、送った役割のものになる
  await role.selectOption('admin')
  answer = await hold()
  await change.click()
  await expect(roleForm.getByRole('button')).toBeDisabled()
  await role.selectOption('site_admin')
  answer()
  await expect(note).toHaveText('変更しました')
  await expect(role).toHaveValue('admin')
  await page.unroute('**/users/manage')
  // 自分で変えた分も、読み込み直したあとは、何も出ない
  await page.reload()
  await expect(role).toHaveValue('admin')
  await expect(note).toHaveText('')
})
