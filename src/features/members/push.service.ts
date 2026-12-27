// スマホの通知を、この端末で受け取る・止める。
import { isPreviewSite } from '@/lib/deployment'
import { ValidationError } from '@/lib/errors'
import { siteBaseUrl } from '@/lib/notifications'
import { listPushEndpoints, parsePushDevice, removePushDevice, savePushDevice, trimPushDevices, tryPushDevice } from '@/lib/push'
import { pushPublicKey } from '@/lib/push-message'
import { rateLimitKey, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'

const DAY_MS = 24 * 60 * 60 * 1000
const TRIES_PER_DAY = 20

/** マイページの設定に要るもの。endpoints は、本人が通知を入れている端末 */
export async function getPushSettings(actor: Actor): Promise<{ publicKey: string; endpoints: string[] }> {
  return { publicKey: pushPublicKey(), endpoints: await listPushEndpoints(actor.id) }
}

/** この端末で受け取る。覚えてから1回送り、届けられなければ取り消す */
export async function addPushDevice(actor: Actor, value: unknown, now: Date): Promise<void> {
  if (isPreviewSite()) throw new ValidationError('確認用のサイトでは、通知を入れられません。本番のサイトで行ってください。')
  const device = parsePushDevice(value)
  if (!(await takeQuota([{ key: rateLimitKey('push-try', actor.id), limit: TRIES_PER_DAY }], DAY_MS, now))) {
    throw new ValidationError('今日は、これ以上やり直せません。明日やり直してください')
  }
  const message = { title: '通知をオンにしました', body: '新しい予定や日程調整が、この端末に届きます。', path: '/profile' }
  // 送る前に覚える。逆にすると、送っている間にパスワードが変わったときに、盗んだ側の端末があとから残る
  await savePushDevice(actor.id, device)
  if (await tryPushDevice(device, message, siteBaseUrl())) return trimPushDevices(actor.id)
  await removePushDevice(actor.id, device.endpoint)
  throw new ValidationError('通知を送れませんでした。時間をおいてやり直してください')
}

export async function stopPushDevice(actor: Actor, endpoint: string): Promise<void> {
  await removePushDevice(actor.id, endpoint)
}
