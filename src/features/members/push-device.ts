// この端末の通知の状態と、オン・オフ（ブラウザの中で動く）。
import { inAppBrowserName } from '@/lib/in-app-browser'

/**
 * on / off = 入れている・いない、denied = 端末の設定で止められている、
 * home-screen = iPhone でホーム画面に追加していない（追加したサイトでしか使えない）、unsupported = 使えないブラウザ
 */
export type PushStatus = 'on' | 'off' | 'denied' | 'home-screen' | 'unsupported'

const isSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** iPad は Mac と名乗るので、指で触れる画面かどうかも見る */
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const isHomeScreenApp = () => window.matchMedia('(display-mode: standalone)').matches

const keyBytes = (publicKey: string) => Uint8Array.from(atob(publicKey.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0))

async function currentRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  return isSupported() ? navigator.serviceWorker.getRegistration('/') : undefined
}

async function currentSubscription(): Promise<PushSubscription | null> {
  return (await (await currentRegistration())?.pushManager.getSubscription()) ?? null
}

/** 送り主の鍵が、いまのサイトのものか。鍵が変わったあとの古い送り先には、もう届かない */
function madeWith(subscription: PushSubscription, publicKey: string): boolean {
  const key = subscription.options.applicationServerKey
  return !key || String(new Uint8Array(key)) === String(keyBytes(publicKey))
}

/** @param endpoints 本人が通知を入れている端末。同じ端末をほかの人が使っていたときは off にする */
export async function readPushStatus(endpoints: string[], publicKey: string): Promise<PushStatus> {
  // アプリの中の画面には、ホーム画面に追加するボタンが無い
  if (inAppBrowserName(navigator.userAgent)) return 'unsupported'
  if (!isSupported()) return isAppleMobile() && !isHomeScreenApp() ? 'home-screen' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const current = await currentSubscription()
  return current && endpoints.includes(current.endpoint) && madeWith(current, publicKey) ? 'on' : 'off'
}

/** ブラウザに送り先を作らせる。先に許可を取っておくこと */
export async function subscribePush(publicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register('/sw.js')
  const { pushManager } = await navigator.serviceWorker.ready
  // 前の送り先が残っていたら作り直す（送り主の鍵が変わっていると、そのままでは使えない）
  await (await pushManager.getSubscription())?.unsubscribe()
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
}

/** この端末の送り先を捨てる。サーバーに残った分は、次に送ったときに「もう無い」と返ってきて消える */
export async function unsubscribePush(): Promise<PushSubscription | null> {
  const current = await currentSubscription()
  await current?.unsubscribe()
  return current
}

/** ログアウトした端末で、送り先を捨て、出したままの通知も消す（次に使う人に見せない） */
export async function forgetPush(): Promise<void> {
  const closeShown = async () => {
    const shown = (await (await currentRegistration())?.getNotifications()) ?? []
    shown.forEach((notification) => notification.close())
  }
  // 片方が失敗しても、もう片方は行う
  await Promise.allSettled([unsubscribePush(), closeShown()])
}
