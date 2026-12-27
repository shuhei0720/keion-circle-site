// スマホとパソコンの通知（Web Push）。端末ごとの送り先の保存と、送信。中身の暗号化は push-message.ts。
import { isPreviewSite } from '@/lib/deployment'
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { prisma } from '@/lib/prisma'
import { encryptPush, vapidHeader, type PushKeys } from '@/lib/push-message'

/** ブラウザが作った、端末への送り先 */
export type PushDeviceInput = PushKeys & { endpoint: string }
type PushDevice = PushDeviceInput & { userId: string }

/** 通知に出すもの。path は、押したときに開くサイト内のページ */
export type PushMessage = { title: string; body: string; path: string }

const DEVICES_PER_USER = 10
const SENDS_AT_ONCE = 20
/** 1台に掛ける長さ。配信元が黙っている日に、催促の定時実行（60秒で切れる）を長く待たせないように短くする */
const SEND_TIMEOUT_MS = 5_000
/** 端末の電源が切れているときに、配信元が預かる長さ（秒） */
const KEEP_SECONDS = 24 * 60 * 60

/** 通知の配信元の URL。端末から届いた URL をそのまま信じると、サーバーに好きな場所へ送らせることができてしまう */
const PUSH_URL = /^https:\/\/(?:fcm\.googleapis\.com|jmt17\.google\.com|[\w-]+\.push\.apple\.com|[\w-]+\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)\/[\w\-.~:/?&=%+,;@!$*]*$/

/** 開発・テストの代役（scripts/dev-storage.js）の URL。間違って本番に設定しても、この端末以外は指せない */
const DEV_URL = /^http:\/\/(?:localhost|127\.0\.0\.1):\d+\/[\w\-/]*$/

/** 送ってよい URL なら、そのまま返す。受け取るときと、送る直前の両方で確かめる */
function allowedEndpoint(endpoint: string): string | null {
  if (PUSH_URL.test(endpoint)) return endpoint
  const dev = process.env.PUSH_DEV_ENDPOINT
  if (dev && endpoint.startsWith(`${dev}/`) && DEV_URL.test(endpoint)) return endpoint
  return null
}

/** 書き方だけが違う URL は断る（同じ端末が、別の端末として何台も登録されないように） */
const isPushEndpoint = (value: string): boolean => value.length <= 1000 && allowedEndpoint(value) !== null && URL.canParse(value) && new URL(value).href === value

const REFUSED = 'このブラウザの通知には送れません'

/** 端末から届いた送り先を確かめる */
export function parsePushDevice(value: unknown): PushDeviceInput {
  const { endpoint, keys } = (value ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null }
  const [p256dh, auth] = [keys?.p256dh, keys?.auth]
  const isKey = (key: unknown, bytes: number): key is string => typeof key === 'string' && /^[\w-]+$/.test(key) && Buffer.from(key, 'base64url').length === bytes
  // 公開鍵は、0x04 で始まる 65 バイト
  if (typeof endpoint !== 'string' || !isPushEndpoint(endpoint) || !isKey(p256dh, 65) || Buffer.from(p256dh, 'base64url')[0] !== 4 || !isKey(auth, 16)) {
    throw new ValidationError(REFUSED)
  }
  return { endpoint, p256dh, auth }
}

/** 端末を覚える。同じ端末を別の人が使い始めたら、その人のものにする */
export async function savePushDevice(userId: string, { endpoint, ...keys }: PushDeviceInput): Promise<void> {
  // 送り先の URL を知っているだけの人に、ほかの人の端末を取らせない（auth は、その端末しか知らない）
  const taken = await prisma.pushDevice.findUnique({ where: { endpoint }, select: { userId: true, auth: true } })
  if (taken && taken.userId !== userId && taken.auth !== keys.auth) throw new ValidationError(REFUSED)
  const owned = { ...keys, userId, createdAt: new Date() }
  await prisma.pushDevice.upsert({ where: { endpoint }, create: { endpoint, ...owned }, update: owned })
}

/** 1人が入れられる台数を超えた分を、古いものから消す */
export async function trimPushDevices(userId: string): Promise<void> {
  const old = await prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip: DEVICES_PER_USER, select: { id: true } })
  if (old.length > 0) await prisma.pushDevice.deleteMany({ where: { id: { in: old.map(({ id }) => id) } } })
}

export async function removePushDevice(userId: string, endpoint: string): Promise<void> {
  await prisma.pushDevice.deleteMany({ where: { userId, endpoint } })
}

export async function listPushEndpoints(userId: string): Promise<string[]> {
  return (await prisma.pushDevice.findMany({ where: { userId }, select: { endpoint: true } })).map(({ endpoint }) => endpoint)
}

/** 1台に送る。gone は、もう使えない送り先（通知を止めた・サイトを消した） */
async function sendToDevice({ endpoint, p256dh, auth }: PushDeviceInput, message: PushMessage, contact: string, now: Date): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const url = allowedEndpoint(endpoint)
    if (!url) throw new Error('通知の配信元ではない URL です')
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: vapidHeader(url, contact, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(KEEP_SECONDS), Urgency: 'high' },
      body: new Uint8Array(encryptPush(JSON.stringify(message), { p256dh, auth })),
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
    if (response.ok) return 'sent'
    if (response.status === 404 || response.status === 410) return 'gone'
    throw new Error(`通知の配信元が ${response.status} を返しました`)
  } catch (err) {
    // 送り先の URL は、知っている人が通知を送るのに使えるので、記録には配信元だけを残す
    log.error('push.send', err, { host: new URL(endpoint).host })
    return 'failed'
  }
}

/** 通知を入れた直後に、届くかを確かめる */
export async function tryPushDevice(device: PushDeviceInput, message: PushMessage, contact: string): Promise<boolean> {
  return (await sendToDevice(device, message, contact, new Date())) === 'sent'
}

/**
 * 通知を送る。送れなくても例外を投げない。使えなくなった送り先は消す
 * @param messages 利用者の ID ごとの中身
 * @returns 1台でも届いた人と、端末はあるのに1台にも届かなかった人
 */
export async function sendPush(messages: Map<string, PushMessage>, contact: string): Promise<{ sent: Set<string>; failed: Set<string> }> {
  const [sent, failed] = [new Set<string>(), new Set<string>()]
  // 確認用のサイトは、本番と同じデータベースを見ていることがある。メールの鍵は無いので、通知も止めないと本物の端末へ届く
  if (isPreviewSite()) return { sent, failed }
  try {
    const devices: PushDevice[] = await prisma.pushDevice.findMany({ where: { userId: { in: [...messages.keys()] } }, select: { userId: true, endpoint: true, p256dh: true, auth: true } })
    const gone: string[] = []
    const now = new Date()
    // 空いた分から次の端末へ送る。返事をしない端末があっても、ほかの人への送信は止まらない
    const sendNext = async (): Promise<void> => {
      for (let device = devices.pop(); device; device = devices.pop()) {
        const result = await sendToDevice(device, messages.get(device.userId)!, contact, now)
        if (result === 'gone') gone.push(device.endpoint)
        else (result === 'sent' ? sent : failed).add(device.userId)
      }
    }
    await Promise.all(Array.from({ length: SENDS_AT_ONCE }, sendNext))
    for (const userId of sent) failed.delete(userId)
    if (gone.length > 0) await prisma.pushDevice.deleteMany({ where: { endpoint: { in: gone } } })
  } catch (err) {
    log.error('push.sendAll', err, { count: messages.size })
    for (const userId of messages.keys()) if (!sent.has(userId)) failed.add(userId)
  }
  return { sent, failed }
}
