import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { createTestDevice } from '@/test-support/push-device'
import { cutActions, loginAsMember, loginAsNewMember, logOut } from './helpers'

// Playwright がふだん使う「画面なし専用」の Chromium は、通知の許可を必ず断る。ふつうの Chromium で動かす
test.use({ channel: [({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined), { scope: 'worker' }] })

const DEV_PUSH = 'http://localhost:3901/push'

/**
 * ブラウザの通知の部品を、代役にする。テスト用のブラウザは、本物の配信元（Google など）につながらない。
 * 送り先は、ページを開き直しても残る
 */
async function fakePush(page: Page, answer: NotificationPermission | 'never' = 'granted') {
  const device = createTestDevice(`${DEV_PUSH}/${randomUUID()}`)
  await page.addInitScript(
    ({ subscription, answer }) => {
      const KEY = 'fake-push'
      // 覚えるのは、送り主の鍵。本物と同じく、作ったときの鍵を持ち続ける
      const current = () => {
        const key = sessionStorage.getItem(KEY)
        const options = { applicationServerKey: key && Uint8Array.from(key.split(',').map(Number)).buffer }
        return key ? { endpoint: subscription.endpoint, options, toJSON: () => subscription, unsubscribe: async () => sessionStorage.removeItem(KEY) } : null
      }
      const pushManager = {
        getSubscription: async () => current(),
        subscribe: async ({ userVisibleOnly, applicationServerKey }: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
          // 本物と同じく、鍵の形が違えば断る
          if (!userVisibleOnly || applicationServerKey.length !== 65 || applicationServerKey[0] !== 4) throw new DOMException('bad key', 'InvalidAccessError')
          sessionStorage.setItem(KEY, String(applicationServerKey))
          return current()
        },
      }
      const registration = { pushManager, getNotifications: async () => [] }
      const define = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { configurable: true, value })
      define(window, 'PushManager', class {})
      define(window, 'Notification', { permission: 'default', requestPermission: () => (answer === 'never' ? new Promise(() => {}) : Promise.resolve(answer)) })
      define(navigator, 'serviceWorker', { register: async () => registration, ready: Promise.resolve(registration), getRegistration: async () => registration })
    },
    { subscription: device.subscription, answer }
  )
  const inbox = async () => ((await (await page.request.get(device.subscription.endpoint)).json()) as string[]).map((body) => device.open(Buffer.from(body, 'base64url')))
  return { inbox, isOn: () => page.evaluate(() => sessionStorage.getItem('fake-push') !== null) }
}
const section = (page: Page) => page.locator('#push')

test('マイページで通知をオンにすると、その場で1通届く。止める・ログアウトすると、オフに戻る', async ({ page }) => {
  const { inbox, isOn } = await fakePush(page)
  await loginAsNewMember(page)
  await page.goto('/profile')
  await section(page).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(page).getByRole('status')).toHaveText('この端末: オン')
  // 同時に流れているほかのテストのお知らせも届くので、最初の1通だけを見る
  expect((await inbox())[0]).toEqual({ title: '通知をオンにしました', body: '新しい予定や日程調整が、この端末に届きます。', path: '/profile' })

  // 別のページへ移ってから「戻る」で帰っても、オンのまま
  await page.getByRole('contentinfo').getByRole('link', { name: '使い方' }).click()
  await page.waitForURL('**/guide')
  await page.goBack()
  await expect(section(page).getByRole('status')).toHaveText('この端末: オン')
  await page.reload()
  await section(page).getByRole('button', { name: 'この端末で止める' }).click()
  await expect(section(page).getByRole('button', { name: 'この端末で受け取る' })).toBeVisible()
  await page.reload()
  await section(page).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(page).getByRole('status')).toHaveText('この端末: オン')
  await logOut(page)
  await expect.poll(isOn).toBe(false)
})

test('ログインの期限が切れた端末では、画面を開いたときに止まる。送り主の鍵が変わったら、オフと出す', async ({ page }) => {
  const { isOn } = await fakePush(page)
  await loginAsNewMember(page)
  await page.goto('/profile')
  await section(page).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(page).getByRole('status')).toHaveText('この端末: オン')

  await page.evaluate(() => sessionStorage.setItem('fake-push', '4,1,2'))
  await page.reload()
  await expect(section(page).getByRole('button', { name: 'この端末で受け取る' })).toBeVisible()
  expect(await isOn()).toBe(true)

  await page.context().clearCookies()
  await page.goto('/posts')
  await expect.poll(isOn).toBe(false)
})

test('通知の許可をたずねられて、答えないままでも、ほかのページへ移れる', async ({ page }) => {
  await fakePush(page, 'never')
  await loginAsMember(page)
  await page.goto('/profile')
  await section(page).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(page).getByRole('button', { name: '設定中…' })).toBeDisabled()
  await page.getByRole('contentinfo').getByRole('link', { name: '使い方' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '使い方' })).toBeVisible()
})

test('通知を断ったとき・返事が届かなかったときは、オンにしない', async ({ page }) => {
  await fakePush(page, 'denied')
  await loginAsMember(page)
  await page.goto('/profile')
  await section(page).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(page)).toContainText('この端末では、通知が止められています')

  const closed = await page.context().newPage()
  await fakePush(closed, 'default')
  await closed.goto('/profile')
  await section(closed).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(closed).getByRole('alert')).toHaveText('通知が許可されていません。もう一度押して、許可してください。')

  const other = await page.context().newPage()
  const { isOn } = await fakePush(other)
  await other.goto('/profile')
  await cutActions(other, '**/profile')
  await section(other).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(other).getByRole('alert')).toHaveText('通知をオンにできませんでした。通信状態を確認してやり直してください。')
  await expect(section(other).getByRole('button', { name: 'この端末で受け取る' })).toBeEnabled()
  // サーバーが覚えていない送り先を、端末に残さない
  expect(await isOn()).toBe(false)
})

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'

for (const { where, userAgent, text } of [
  { where: 'Safari では、ホーム画面に追加する手順を出す', userAgent: `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, text: 'Safari の共有ボタンから「ホーム画面に追加」を選ぶ' },
  { where: 'LINE の中では、ふだんのブラウザで開くように出す', userAgent: `${IPHONE} Mobile/15E148 Safari Line/15.9.0`, text: 'LINE などのアプリの中なら、ふだんのブラウザで開いてください。' },
]) {
  test(`iPhone の ${where}`, async ({ browser }) => {
    const context = await browser.newContext({ userAgent })
    const page = await context.newPage()
    // iPhone の Safari には、この部品が無い
    await page.addInitScript(() => Reflect.deleteProperty(window, 'PushManager'))
    await loginAsMember(page)
    await page.goto('/profile')
    await expect(section(page)).toContainText(text)
    await expect(section(page).getByRole('button')).toHaveCount(0)
    await context.close()
  })
}

test('届いた通知を出し、押すとそのページを開く', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', '配信元の代わりに通知を届けられるのは、Chromium だけ')
  // サーバーが端末へ送った中身を、そのまま使う
  const sender = await page.context().newPage()
  const { inbox } = await fakePush(sender)
  await loginAsNewMember(sender)
  await sender.goto('/profile')
  await section(sender).getByRole('button', { name: 'この端末で受け取る' }).click()
  await expect(section(sender).getByRole('status')).toHaveText('この端末: オン')
  const [message] = await inbox()

  await page.context().grantPermissions(['notifications'])
  await page.goto('/')
  const client = await page.context().newCDPSession(page)
  const registered = new Promise<string>((resolve) => client.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)))
  await client.send('ServiceWorker.enable')
  const started = page.context().waitForEvent('serviceworker')
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
  })
  const worker = await started
  // 出し終える前に一覧を読むと、Chromium が「出ていない通知」として消してしまう。1件ずつ、出し終わるのを待つ
  await worker.evaluate(() => {
    const { registration } = self as unknown as { registration: ServiceWorkerRegistration }
    const show = registration.showNotification.bind(registration)
    Object.assign(self, { finished: 0 })
    registration.showNotification = async (...args) => {
      await show(...args)
      ;(self as unknown as { finished: number }).finished++
    }
  })
  let delivered = 0
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body, data }) => ({ title, body, data })))
  const deliver = async (sent: unknown) => {
    await client.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await registered, data: JSON.stringify(sent) })
    delivered++
    await expect.poll(() => worker.evaluate(() => (self as unknown as { finished: number }).finished)).toBe(delivered)
  }

  await deliver(message)
  expect(await shown()).toEqual([{ title: '通知をオンにしました', body: '新しい予定や日程調整が、この端末に届きます。', data: { path: '/profile' } }])
  // 開くページが同じでも、前の知らせを消さずに並べる（予定の取り消しは、どれも予定の一覧を開く）
  await deliver({ title: '予定の取り消し「練習」', body: '', path: '/schedule' })
  await deliver({ title: '予定の取り消し「ライブ」', body: '', path: '/schedule' })
  expect((await shown()).map(({ title }) => title).sort()).toEqual(['通知をオンにしました', '予定の取り消し「ライブ」', '予定の取り消し「練習」'].sort())

  // 押す操作はテストからはできないので、押したときに届くものを渡す
  const opened = await worker.evaluate(async () => {
    const scope = self as unknown as { registration: ServiceWorkerRegistration; clients: { openWindow: (url: string) => Promise<null> } }
    const urls: string[] = []
    scope.clients.openWindow = async (url) => {
      urls.push(url)
      return null
    }
    const notification = (await scope.registration.getNotifications()).find(({ title }) => title === '通知をオンにしました')
    self.dispatchEvent(Object.assign(new Event('notificationclick'), { notification, waitUntil: () => undefined }))
    return urls
  })
  expect(opened).toEqual(['/profile'])
  await expect.poll(async () => (await shown()).length).toBe(2)
})
