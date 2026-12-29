import { randomUUID } from 'node:crypto'
import { expect, type Browser, type Page } from '@playwright/test'
import { createTestDevice } from '@/test-support/push-device'
import { withDatabase } from './database'
import { DEV_PUSH, fakePush, IPHONE } from './fake-push'
import { loginAsNewMember } from './helpers'
import { test } from './test'

// 通知の許可を扱えるのは、ふつうの Chromium だけ（push.spec.ts と同じ）
test.use({ channel: [({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined), { scope: 'worker' }] })

const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'

const note = (page: Page) => page.locator('.setup-note')
/** iPhone のホーム画面に追加する動画 */
const installClip = (page: Page) => page.locator('#setup').getByRole('button', { name: /^「iPhone のホーム画面に追加する」の動画を/ })
const setUp = (page: Page) => page.getByRole('main').getByRole('button', { name: '設定する' })

async function openAs(browser: Browser, userAgent: string): Promise<Page> {
  return (await browser.newContext({ userAgent })).newPage()
}

/** Chrome の「ホーム画面に追加できる」の合図を出す。refuse = 押してから時間がたっていて、1回目は断られる */
async function offerInstall(page: Page, refuse = false): Promise<void> {
  await page.evaluate((refuse) => {
    const store = window as unknown as { installs: number; refuse: boolean; allowedFirst: boolean }
    Object.assign(store, { installs: 0, refuse })
    const prompt = async () => {
      if (store.refuse) {
        store.refuse = false
        throw new DOMException('gesture', 'NotAllowedError')
      }
      store.installs++
      store.allowedFirst = Notification.permission === 'granted'
    }
    window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt }))
  }, refuse)
}
const installs = (page: Page) => page.evaluate(() => (window as unknown as { installs: number }).installs)

test('ホームの上の「設定する」を1回押すと、通知がオンになる。終わると出なくなる', async ({ page }) => {
  const { inbox } = await fakePush(page)
  await loginAsNewMember(page)
  await expect(note(page)).toContainText('通知: 未設定')
  await setUp(page).click()
  await expect(note(page)).toHaveCount(0)
  expect((await inbox())[0]).toMatchObject({ title: '通知をオンにしました' })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
  await expect(note(page)).toHaveCount(0)
  await page.goto('/start')
  await expect(page.locator('#setup').getByRole('status')).toHaveText('設定が終わりました。')
})

test('「今はしない」を押すと、読み込み直しても出ない。はじめの設定は、あとからでもできる', async ({ page }) => {
  await fakePush(page)
  await loginAsNewMember(page)
  await note(page).getByRole('button', { name: '今はしない' }).click()
  await expect(note(page)).toHaveCount(0)
  // 30日たつと、また出る
  const mark = (await page.context().cookies()).find(({ name }) => name === 'setup-later')
  expect(Math.round((mark!.expires - Date.now() / 1000) / 86400)).toBe(30)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
  await expect(note(page)).toHaveCount(0)

  await page.goto('/start')
  await setUp(page).click()
  await expect(page.locator('#setup').getByRole('status')).toHaveText('設定が終わりました。')
  await page.getByRole('main').getByRole('link', { name: '日程調整に答える' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '日程調整' })).toBeVisible()
})

test('通知を断ると、直し方が出る', async ({ page }) => {
  await fakePush(page, 'denied')
  await loginAsNewMember(page)
  await page.goto('/start')
  await setUp(page).click()
  await expect(page.locator('#setup')).toContainText('この端末では、通知が止められています')
  await expect(setUp(page)).toHaveCount(0)
})

test('ホームで通知を断っても、直し方が出る。Android でも、追加の確認は出さない', async ({ browser }) => {
  const page = await openAs(browser, ANDROID)
  await fakePush(page, 'denied')
  await loginAsNewMember(page)
  await offerInstall(page)
  await setUp(page).click()
  await expect(page.getByRole('alert').filter({ hasText: 'この端末では、通知が止められています' })).toBeVisible()
  await expect(setUp(page)).toHaveCount(0)
  expect(await installs(page)).toBe(0)
  // 開き直したときは、理由を出さずに、直し方のページへのリンクだけにする
  await page.reload()
  await note(page).getByRole('link', { name: '設定する' }).click()
  await expect(page.locator('#setup')).toContainText('この端末では、通知が止められています')
  await page.goto('/')
  await expect(note(page).getByRole('link', { name: '設定する' })).toBeVisible()
  await expect(page.getByText('この端末では、通知が止められています')).toHaveCount(0)
  await page.context().close()
})

test('マイページで通知を止めた人には、ホームで「未設定」と出さない', async ({ page }) => {
  await fakePush(page)
  await loginAsNewMember(page)
  await setUp(page).click()
  await expect(note(page)).toHaveCount(0)
  await page.goto('/profile')
  await page.getByRole('button', { name: 'この端末で止める' }).click()
  await expect(page.getByRole('button', { name: 'この端末で受け取る' })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'ホーム' })).toBeVisible()
  await expect(note(page)).toHaveCount(0)
})

test('Android では、同じ1回で、ホーム画面への追加の確認も出る', async ({ browser }) => {
  const page = await openAs(browser, ANDROID)
  await fakePush(page)
  await loginAsNewMember(page)
  // 合図は、別のページで届くこともある
  await offerInstall(page)
  await page.getByRole('contentinfo').getByRole('link', { name: '使い方' }).click()
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'ホーム' }).click()
  await setUp(page).click()
  await expect(note(page)).toHaveCount(0)
  expect(await installs(page)).toBe(1)
  // 先に追加の確認を出すと、通知の許可を聞けなくなる
  expect(await page.evaluate(() => (window as unknown as { allowedFirst: boolean }).allowedFirst)).toBe(true)
  await page.context().close()
})

test('Android のホームで追加の確認を断られたら、マイページに、あとから押せるボタンが残る', async ({ browser }) => {
  const page = await openAs(browser, ANDROID)
  await fakePush(page)
  await loginAsNewMember(page)
  await offerInstall(page, true)
  await setUp(page).click()
  await expect(note(page)).toHaveCount(0)
  expect(await installs(page)).toBe(0)
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: 'マイページ' }).click()
  await page.getByRole('button', { name: 'ホーム画面に追加' }).click()
  await expect(page.getByRole('button', { name: 'ホーム画面に追加' })).toHaveCount(0)
  expect(await installs(page)).toBe(1)
  await page.context().close()
})

test('Android で追加の確認を断られたら、はじめの設定に、あとから押せるボタンが残る', async ({ browser }) => {
  const phone = await openAs(browser, ANDROID)
  await fakePush(phone)
  await loginAsNewMember(phone)
  await phone.goto('/start')
  await expect(setUp(phone)).toBeVisible()
  await offerInstall(phone, true)
  await expect(phone.locator('#setup')).toContainText('ホーム画面への追加も続けて出ます。')
  await expect(installClip(phone)).toHaveCount(0)
  await setUp(phone).click()
  await expect(phone.locator('#setup').getByRole('status')).toHaveText('設定が終わりました。')
  expect(await installs(phone)).toBe(0)
  await phone.getByRole('button', { name: 'ホーム画面に追加' }).click()
  await expect(phone.getByRole('button', { name: 'ホーム画面に追加' })).toHaveCount(0)
  expect(await installs(phone)).toBe(1)
  await phone.context().close()
})

test('パソコンでは、ホーム画面への追加を出さない', async ({ browser }) => {
  const page = await openAs(browser, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36')
  await fakePush(page)
  await loginAsNewMember(page)
  await page.goto('/start')
  await expect(setUp(page)).toBeVisible()
  await offerInstall(page)
  await expect(page.locator('#setup')).not.toContainText('ホーム画面への追加')
  await page.context().close()
})

test('ホーム画面から開いた iPhone では、追加する手順と動画を出さない', async ({ browser }) => {
  const phone = await openAs(browser, `${IPHONE} Mobile/15E148`)
  await fakePush(phone)
  await loginAsNewMember(phone)
  await phone.goto('/start')
  await expect(setUp(phone)).toBeVisible()
  await expect(installClip(phone)).toHaveCount(0)
  await phone.context().close()

  // 通知を使えない古い iOS では、使えないことだけを伝える
  const old = await openAs(browser, `${IPHONE} Mobile/15E148`)
  await old.addInitScript(() => {
    Reflect.deleteProperty(window, 'PushManager')
    const matchMedia = window.matchMedia.bind(window)
    window.matchMedia = (query) => matchMedia(query === '(display-mode: standalone)' ? 'all' : query)
  })
  await loginAsNewMember(old)
  await old.goto('/start')
  await expect(old.locator('#setup')).toContainText('iPhone は iOS 16.4 から使えます。')
  await expect(installClip(old)).toHaveCount(0)
  await old.context().close()
})

test('iPhone の Safari では、ホーム画面に追加する手順と動画が出る。LINE の中では、ブラウザで開くリンクが出る', async ({ browser }) => {
  const safari = await openAs(browser, `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`)
  // iPhone の Safari には、この部品が無い
  await safari.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'))
  await loginAsNewMember(safari)
  await note(safari).getByRole('link', { name: '設定する' }).click()
  await expect(safari).toHaveURL('/start')
  await expect(safari.locator('#setup').getByRole('listitem')).toHaveCount(3)
  await expect(safari.locator('#setup')).toContainText('Safari の共有ボタンから「ホーム画面に追加」を選ぶ')
  await expect(safari.locator('#setup')).toContainText('ホームの上に出る「設定する」を押す')
  // 画面に入ると動く
  await installClip(safari).scrollIntoViewIfNeeded()
  await expect.poll(() => installClip(safari).locator('video').evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.2)
  await expect(setUp(safari)).toHaveCount(0)
  // 「今はしない」の印は、追加したサイトにも写る。ホームの上に出ない人には、マイページを案内する
  await safari.goto('/')
  await note(safari).getByRole('button', { name: '今はしない' }).click()
  await expect(note(safari)).toHaveCount(0)
  await safari.goto('/start')
  await expect(safari.locator('#setup')).toContainText('マイページの「スマホの通知」で「この端末で受け取る」を押す')
  await safari.context().close()

  // ほかの端末で受け取っている人にも、ホームの上には出ない
  const second = await openAs(browser, `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`)
  await second.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'))
  const { email } = await loginAsNewMember(second)
  const { subscription } = createTestDevice(`${DEV_PUSH}/${randomUUID()}`)
  await withDatabase((prisma) => prisma.pushDevice.create({ data: { endpoint: subscription.endpoint, ...subscription.keys, user: { connect: { email } } } }))
  await second.goto('/start')
  await expect(second.locator('#setup')).toContainText('マイページの「スマホの通知」で「この端末で受け取る」を押す')
  await second.context().close()

  const line = await openAs(browser, `${IPHONE} Mobile/15E148 Safari Line/15.9.0`)
  await loginAsNewMember(line)
  await line.goto('/start')
  await expect(line.getByRole('main').getByRole('link', { name: 'ブラウザで開く' })).toHaveAttribute('href', /\/start\?openExternalBrowser=1$/)
  await line.context().close()
})

test('登録の画面は、押すと済む Google を先に出し、メールの欄は畳んでおく', async ({ page }) => {
  await page.goto('/auth/signup')
  await expect(page.locator('input[name="callbackUrl"]')).toHaveValue('/start')
  const [google, mail] = [page.getByRole('button', { name: 'Google で登録' }), page.getByText('メールアドレスで登録')]
  expect((await google.boundingBox())!.y).toBeLessThan((await mail.boundingBox())!.y)
  await expect(page.getByLabel('名前')).toBeHidden()
  await mail.click()
  await expect(page.getByLabel('名前')).toBeVisible()
})
