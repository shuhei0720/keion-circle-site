// 部の YouTube チャンネルとつなぐユースケース（つなぐ・切る・鍵を保つ）と、鍵を使って YouTube に頼む入口。
import { randomBytes } from 'node:crypto'
import { ValidationError, YouTubeLimitError } from '@/lib/errors'
import { assertSiteAdmin } from '@/lib/authorize'
import { isPreviewSite } from '@/lib/deployment'
import { log } from '@/lib/logging/logger'
import { sendNotice, siteBaseUrl } from '@/lib/notifications'
import { claimOnce, clearRateLimit, takeQuota } from '@/lib/rate-limit'
import { openSecret, sealSecret } from '@/lib/secret-box'
import type { Actor } from '@/lib/session'
import { dayKey, instantToWallClock } from '@/lib/wallclock'
import { YOUTUBE_SCOPE, YouTubeApiError, YouTubeDisconnectedError, consentUrl, exchangeCode, getOwnChannel, refreshAccessToken, revokeToken } from '@/lib/youtube-api'
import { listSiteAdminRecipients } from '@/features/members/members.service'
import { isLimitReason, refusalMessage, type ConnectResult } from './youtube.logic'
import { findConnection, markConnectionExpired, removeConnection, saveConnection } from './youtube.repository'
import type { ConnectionInfo } from './youtube.types'

const TOKEN_PURPOSE = 'youtube-refresh-token'
/** 切れたままのとき、お知らせメールをもう一度送るまでの間隔 */
const NOTICE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000
const RECONNECT = 'YouTube との接続が切れています。サイト管理者が「動画の管理」でつなぎ直してください。'
const NOT_CONNECTED = 'YouTube とつながっていません。'
/** 確認用のサイトが本番と同じデータベースを見ていると、本番の接続が変わってしまう */
const PREVIEW = '確認用のサイトでは、つなぐ・切る操作はできません。本番のサイトで行ってください。'

type Connection = NonNullable<Awaited<ReturnType<typeof findConnection>>>

/**
 * 保存した鍵。切れている・元に戻せないときは null。
 * 戻せないこと（AUTH_SECRET が違う）は、データベースには書かない。同じデータベースを見る確認用のサイトが、本番の接続を「切れた」にしないため
 */
const usableKey = (connection: Connection): string | null => (connection.expiredAt ? null : openSecret(connection.refreshToken, TOKEN_PURPOSE))

/** YouTube を使う処理。鍵が切れていたら記録し、断られた理由は利用者に分かる文にする */
export async function withYouTube<T>(run: (token: string, connection: Connection) => Promise<T>): Promise<T> {
  const connection = await findConnection()
  if (!connection) throw new ValidationError(NOT_CONNECTED)
  const refreshToken = usableKey(connection)
  if (!refreshToken) throw new ValidationError(RECONNECT)
  try {
    return await run(await refreshAccessToken(refreshToken), connection)
  } catch (err) {
    if (err instanceof YouTubeDisconnectedError) {
      await markConnectionExpired(connection.refreshToken, new Date())
      throw new ValidationError(RECONNECT)
    }
    throw translate(err)
  }
}

/** YouTube が断った理由のうち、利用者に伝えるものを ValidationError にする */
function translate(err: unknown): unknown {
  if (!(err instanceof YouTubeApiError)) return err
  const message = refusalMessage(err.status, err.reason)
  if (!message) return err
  log.warn('youtube.refused', { status: err.status, reason: err.reason })
  return isLimitReason(err.reason) ? new YouTubeLimitError(message) : new ValidationError(message)
}

// ---------- つなぐ ----------

/** Google の「承認済みのリダイレクト URI」に登録する URL */
export const youtubeRedirectUri = (): string => `${siteBaseUrl()}/api/youtube/callback`

/** 動画の送り先。expired のときは、つなぎ直すまで動画を上げられない */
export async function youtubeState(): Promise<'none' | 'ready' | 'expired'> {
  const connection = await findConnection()
  return connection ? (usableKey(connection) ? 'ready' : 'expired') : 'none'
}

/** 画面に出す、いまの接続 */
export async function connectionInfo(): Promise<(ConnectionInfo & { channelId: string }) | null> {
  const connection = await findConnection()
  if (!connection) return null
  const { channelId, channelTitle, connectedAt } = connection
  return { channelId, channelTitle, connectedAt, expired: usableKey(connection) === null }
}

/** つなぐ操作を始める（サイト管理者）。state は、戻ってきたのが同じブラウザかを確かめる合い言葉 */
export function beginConnection(actor: Actor): { url: string; state: string } {
  assertSiteAdmin(actor)
  if (isPreviewSite()) throw new ValidationError(PREVIEW)
  const state = randomBytes(24).toString('base64url')
  return { url: consentUrl(youtubeRedirectUri(), state), state }
}

/** Google の画面から戻ってきたあと、鍵を受け取って保存する（サイト管理者） */
export async function finishConnection(actor: Actor, code: string, now: Date): Promise<ConnectResult> {
  assertSiteAdmin(actor)
  try {
    const { accessToken, refreshToken, scopes } = await exchangeCode(code, youtubeRedirectUri())
    if (!scopes.includes(YOUTUBE_SCOPE)) return 'scope'
    if (!accessToken || !refreshToken) return 'failed'
    const channel = await getOwnChannel(accessToken)
    if (!channel) return 'channel'
    await saveConnection({ channelId: channel.id, channelTitle: channel.title, refreshToken: sealSecret(refreshToken, TOKEN_PURPOSE), connectedById: actor.id }, now)
    log.info('youtube.connected', { userId: actor.id, channelId: channel.id })
    return 'connected'
  } catch (err) {
    if (err instanceof YouTubeDisconnectedError) return 'expired'
    if (err instanceof YouTubeApiError) {
      if (['accessNotConfigured', 'SERVICE_DISABLED'].includes(err.reason)) return 'api'
      if (['youtubeSignupRequired', 'channelNotFound'].includes(err.reason)) return 'channel'
    }
    log.error('youtube.connect', err, { userId: actor.id })
    return 'failed'
  }
}

/** 接続を切る（サイト管理者）。上げた動画はそのまま残る */
export async function disconnectYouTube(actor: Actor): Promise<void> {
  assertSiteAdmin(actor)
  if (isPreviewSite()) throw new ValidationError(PREVIEW)
  const connection = await findConnection()
  if (!connection) return
  const refreshToken = usableKey(connection)
  if (!refreshToken && !connection.expiredAt) log.warn('youtube.revokeSkipped', { userId: actor.id })
  // 取り消しを Google に伝えられなくても、このサイトからは鍵を消す
  if (refreshToken) await revokeToken(refreshToken).catch((err) => log.error('youtube.revoke', err, { userId: actor.id }))
  await removeConnection(connection.refreshToken)
  log.info('youtube.disconnected', { userId: actor.id })
}

/**
 * 毎日1回、鍵を使う。半年使わないと、鍵が無効になるため。何度呼ばれても、動くのは1日1回だけ。
 * 切れていたら、サイト管理者にメールで知らせる。つなぎ直すまでの間、1週間に1通だけ送る（届かなかったら、翌日にやり直す）
 */
export async function keepYouTubeConnection(now: Date): Promise<void> {
  const connection = await findConnection()
  if (!connection || isPreviewSite()) return
  if (!(await claimOnce(`youtube-keep:${dayKey(instantToWallClock(now))}`, now))) return
  try {
    await withYouTube(async () => undefined)
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err
  }
  // だれかが動画を選んだときなど、先に切れたと分かっていた場合も、ここで知らせる
  if ((await youtubeState()) !== 'expired') return
  // 宛先は、送る枠を取る前に読む（読めなかったときに、1週間送らなくなるため）
  const recipients = await listSiteAdminRecipients()
  const key = `youtube-expired:${connection.connectedAt.toISOString()}`
  if (!(await takeQuota([{ key, limit: 1 }], NOTICE_INTERVAL_MS, now))) return
  const { sent } = await sendNotice(recipients, {
    subject: '【BOLD 軽音】YouTube との接続が切れました',
    lines: ['YouTube との接続が切れたため、サイトから動画を上げられません。', '「動画の管理」でつなぎ直してください。上げた動画は残っています。'],
    linkLabel: '動画の管理を開く',
    path: '/posts/videos',
  })
  if (sent === 0) await clearRateLimit([key])
}
