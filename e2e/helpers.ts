import { expect, type Browser, type Locator, type Page } from '@playwright/test'
import { createTempMember, type TempUser } from './temp-users'
import { E2E_PASSWORD, E2E_PREFIX, E2E_USERS, type E2eUserKey } from './users'

/** ログイン画面から、メールアドレスとパスワードでログインする */
export async function loginWith(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/auth/signin')
  await page.getByRole('textbox', { name: 'メールアドレス' }).fill(email)
  await page.getByLabel('パスワード').fill(password)
  await page.getByRole('button', { name: 'ログイン', exact: true }).click()
  await page.waitForURL('/')
  await expect(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'マイページ' })).toBeVisible()
}

/** マイページのいちばん下からログアウトする（終わるのを待つ。待たずに移動すると、ブラウザがログアウトの送信を取り消すことがある） */
export async function logOut(page: Page): Promise<void> {
  await page.goto('/profile')
  await page.getByRole('button', { name: 'ログアウト' }).click()
  await expect(page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ログイン' })).toBeVisible()
}

/** 固定の利用者（e2e/users.ts）でログインする */
export const loginAs = (page: Page, who: E2eUserKey) => loginWith(page, E2E_USERS[who].email, E2E_PASSWORD)

export const loginAsSiteAdmin = (page: Page) => loginAs(page, 'siteAdmin')
export const loginAsAdminRole = (page: Page) => loginAs(page, 'admin')
export const loginAsMember = (page: Page) => loginAs(page, 'member')

/** 使い捨てのメンバーを作ってログインする。1人あたりの回数に上限のある操作を試すときに使う */
export async function loginAsNewMember(page: Page, role?: 'member' | 'admin'): Promise<TempUser> {
  const user = await createTempMember(role)
  await loginWith(page, user.email, E2E_PASSWORD)
  return user
}

/** 別の人として同時に操作するための、ログイン済みのページを新しく開く */
export async function newPageAs(browser: Browser, who: E2eUserKey): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await loginAs(page, who)
  return page
}

/** 文字を、そのまま正規表現に入れられる形にする */
export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** テストごとに重ならない題名を作る。後始末は「E2E 」で始まるものを消す */
export function uniqueTitle(label: string): string {
  return `${E2E_PREFIX}${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** 進める前に出る、確認の窓（「削除しますか？」など）と、知らせの窓 */
export const askBox = (page: Page): Locator => page.getByRole('alertdialog')

/** 押すと確認の窓が出るボタンを押し、進めるほう（「削除する」など）を押す。窓のボタンが、開くボタンと同じ場所に出る画面もあるので、2回目は pressByKey で押す */
export async function pressAndAgree(button: Locator): Promise<void> {
  await button.click()
  const box = askBox(button.page())
  // 改行の書き方を間違えて、記号のまま出ていないか
  await expect(box).not.toContainText('\\n')
  await pressByKey(box.getByRole('button').first())
}

/** 画面の準備が、target まで進むのを待つ。React は、準備に入った要素に印を付ける。欄を見たあとなら、下にある送信ボタンを渡す */
export async function waitReady(target: Locator): Promise<void> {
  await expect.poll(() => target.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps')))).toBe(true)
}

/** リンクで飛んだ先の見出しが画面に入っていて、上に貼り付いたメニュー（パソコンの幅）の下に隠れていないか */
export async function expectBelowMenu(heading: Locator): Promise<void> {
  await expect(heading).toBeInViewport()
  const menu = (await heading.page().locator('.site-nav').boundingBox())!
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(menu.y + menu.height)
}

/**
 * 時刻の欄を、人と同じように、時・分（と午前・午後）を1つずつ消して空にする。
 * fill('') はプログラムで空にするので、Safari と同じ仕組みのブラウザでは「正しくない入力」が残り、フォームが送れない（https://bugs.webkit.org/show_bug.cgi?id=269641）
 */
export async function clearTime(field: Locator): Promise<void> {
  const { keyboard } = field.page()
  await field.focus()
  // field.press は、押すたびに欄を選び直すので、WebKit では毎回「時」に戻る
  for (let part = 0; part < 3; part++) {
    await keyboard.press('Backspace')
    await keyboard.press('ArrowRight')
  }
  await expect(field).toHaveValue('')
  // 一部だけ消えたときも、値は空になる
  expect(await field.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(false)
}

/** 空けてもよい日付・時刻の欄の横の「消す」。読み上げの名前は、見えない文字（「締切を」）と見える文字の間が空く */
export const clearButton = (page: Page, label: string) => page.getByRole('button', { name: `${label}を 消す`, exact: true })

/** 日程を決める画面の「スタジオの予約」［これから・済み］ */
export const booking = (page: Page) => page.getByRole('radiogroup', { name: 'スタジオの予約' })

/**
 * 画面を動かすプログラムが届くのを止める（遅い回線のまね）。画面は waitUntil: 'commit' で開く。
 * 戻り値は、止めた分を届かせて、target の準備を待つ
 */
export async function holdScripts(page: Page): Promise<(target: Locator) => Promise<void>> {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await held
    await route.continue()
  })
  return async (target) => {
    release()
    await waitReady(target)
  }
}

/** サーバーへの操作（POST）だけを、届く前に切る。戻すときは page.unroute(path) */
export async function cutActions(page: Page, path: string): Promise<void> {
  await page.route(path, (route) => (route.request().method() === 'POST' ? route.abort('connectionreset') : route.fallback()))
}

/** サーバーへの操作（POST）だけを、ms ミリ秒待ってから届ける（電波が弱いとき）。戻すときは page.unroute(path) */
export async function slowActions(page: Page, path: string, ms: number): Promise<void> {
  await page.route(path, async (route) => {
    if (route.request().method() === 'POST') await new Promise((done) => setTimeout(done, ms))
    await route.fallback()
  })
}

/**
 * 文面をコピーするボタンを押し、コピーされた文面を返す。
 * クリップボードの許可を出して中身を読めるのは Chromium だけなので、ほかのブラウザでは、書き込む所だけを差し替えて受け取る
 */
export async function copiedText(page: Page, button: Locator, browserName: string): Promise<string> {
  const real = browserName === 'chromium'
  if (real) await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  else await replaceClipboard(page, 'record')
  // 画面の準備が終わる前に押しても、何も起きない。コピーできるまで押し直す
  const copied = page.getByRole('button', { name: 'コピーしました' })
  await expect(async () => {
    if (!(await copied.isVisible())) await button.click({ timeout: 1000 })
    await expect(copied).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  return page.evaluate((read) => (read ? navigator.clipboard.readText() : (document.body.dataset.copied ?? '')), real)
}

/** クリップボードへの書き込みを差し替える。record = 受け取った文面を残す、refuse = 断る */
export async function replaceClipboard(page: Page, mode: 'record' | 'refuse') {
  await page.evaluate((refuse) => {
    const writeText = async (text: string) => {
      if (refuse) throw new DOMException('断る', 'NotAllowedError')
      document.body.dataset.copied = text
    }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  }, mode === 'refuse')
}

/**
 * 少し前に、同じ場所の別のボタンを押したあとで押す。テストは人より速く、続けて2回押したと見なされることがあるので、
 * 見なされることのないキーボードで押す（src/components/double-tap.ts）
 */
export async function pressByKey(button: Locator): Promise<void> {
  // press は click と違い、押せるようになるのを待たない
  await expect(button).toBeEnabled()
  await button.press('Enter')
}

/**
 * 画面の同じ場所（左上から 100px）を、決めた時刻に押したことにする。続けて2回押したときの動きを、返事の速さに左右されずに確かめるため
 * @param at その画面を開いてからのミリ秒。間を空けて押すときは、返事の待ち時間より十分あと（20秒など）にする
 * @returns 押したことが効いたか（画面のプログラムが止めたら false）
 */
export const tapAt = (button: Locator, at: number): Promise<boolean> =>
  button.evaluate((element, timeStamp) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 100, clientY: 100 })
    Object.defineProperty(event, 'timeStamp', { value: timeStamp })
    return element.dispatchEvent(event)
  }, at)
