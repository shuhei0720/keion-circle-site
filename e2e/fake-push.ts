import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { createTestDevice } from '@/test-support/push-device'

/** iPhone のブラウザの名乗り（後ろに、ブラウザごとの分を足す） */
export const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'

export const DEV_PUSH = 'http://localhost:3901/push'

/**
 * ブラウザの通知の部品を、代役にする。テスト用のブラウザは、本物の配信元（Google など）につながらない。
 * 送り先と、断ったことは、ページを開き直しても残る
 */
export async function fakePush(page: Page, answer: NotificationPermission | 'never' = 'granted') {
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
      const notification = {
        permission: sessionStorage.getItem('fake-push-refused') ? 'denied' : 'default',
        requestPermission: () => {
          if (answer === 'never') return new Promise(() => {})
          notification.permission = answer
          if (answer === 'denied') sessionStorage.setItem('fake-push-refused', '1')
          return Promise.resolve(answer)
        },
      }
      define(window, 'Notification', notification)
      define(navigator, 'serviceWorker', { register: async () => registration, ready: Promise.resolve(registration), getRegistration: async () => registration })
    },
    { subscription: device.subscription, answer }
  )
  const inbox = async () => ((await (await page.request.get(device.subscription.endpoint)).json()) as string[]).map((body) => device.open(Buffer.from(body, 'base64url')))
  return { inbox, isOn: () => page.evaluate(() => sessionStorage.getItem('fake-push') !== null) }
}
