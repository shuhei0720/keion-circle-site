// YouTube に置く動画の判定・変換（純粋関数）。
import type { LongUploads, VideoText } from '@/lib/youtube-api'
import type { ManagedVideo, MoveStage, VideoCondition } from './youtube.types'

/** このサイトから上げた動画に付ける目印（YouTube のタグ） */
export const SITE_TAG = 'keion-circle-site'

/** 送り終えたのに、YouTube がまだ動画を出しそろえていないときの文。選び直させない（同じ動画が2本になる） */
export const UPLOAD_NOT_FINISHED = '送り終えましたが、YouTube の受け付けが終わりません。しばらくしてから「動画の管理」を開いて確かめてください。'

/**
 * 上げた動画の情報を、YouTube がまだ出しそろえていないかもしれない、とみなす長さ。
 * 出そろうのは数分のうちだが、上げた日時が「送りはじめ」でも足りるように、長い動画を送る時間も入れて1日にする
 */
const UPLOAD_SETTLING_MS = 24 * 60 * 60_000

type UploadedVideo = { channelId: string; tags: string[]; publishedAt: string | null }

/** つないだチャンネルに、このサイトから上げた動画か */
export const isSiteUpload = (video: UploadedVideo, channelId: string): boolean => video.channelId === channelId && video.tags.includes(SITE_TAG)

/**
 * 送り終えた動画を、記録してよいか。
 * 上げた直後は、目印のタグがまだ付いていない形で YouTube が返すことがある（2026-12-31 に本番で起きた）。その間は wait（少し待って聞き直す）
 */
export function uploadedVideoState(video: UploadedVideo, channelId: string, now: Date): 'ours' | 'wait' | 'foreign' {
  if (isSiteUpload(video, channelId)) return 'ours'
  // 別のチャンネルの動画は、待っても変わらない
  if (video.channelId !== '' && video.channelId !== channelId) return 'foreign'
  // 上げた日時がまだ無いもの・読めないものは、出そろっていないとみなす
  const age = now.getTime() - Date.parse(video.publishedAt ?? '')
  return age >= UPLOAD_SETTLING_MS ? 'foreign' : 'wait'
}

/** つなぐ操作の合い言葉を入れる Cookie */
export const OAUTH_STATE_COOKIE = 'youtube-oauth-state'

/** YouTube に上げられる大きさ */
const MAX_BYTES = 256 * 1024 ** 3

const TITLE_LENGTH = 100

/** YouTube の題名に使えない記号を除き、長さを収める。空になったら「活動報告の動画」 */
export function cleanTitle(value: string): string {
  const text = value.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim()
  return cut(text, TITLE_LENGTH) || '活動報告の動画'
}

/** 絵文字の途中で切らないように縮める（長さは YouTube と同じく UTF-16 で数える） */
function cut(text: string, length: number): string {
  if (text.length <= length) return text
  let result = ''
  for (const char of text) {
    if (result.length + char.length > length) break
    result += char
  }
  return result.trim()
}

/** 報告に付いた動画の題名。2本以上あるときは番号を付ける */
export function videoTitle(postTitle: string, index: number, total: number): string {
  if (total <= 1) return cleanTitle(postTitle)
  const suffix = ` ${index + 1}`
  return cut(cleanTitle(postTitle), TITLE_LENGTH - suffix.length) + suffix
}

/** YouTube に付ける情報。link は活動報告の URL（公開していなければ null） */
export const videoText = (title: string, link: string | null): VideoText => ({ title, description: link ? `活動報告: ${link}` : '', tags: [SITE_TAG] })

/** 選んだファイルを、YouTube へ送れるか。送れないときは理由を返す */
export function fileProblem(size: unknown): string | null {
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) return '動画の情報が正しくありません'
  if (size === 0) return '動画の中身が空です。選び直してください。'
  if (size > MAX_BYTES) return '動画が大きすぎます（256GB まで）'
  return null
}

/** チャンネルによっては上げられない長さ（15分を超える）か。長さが分からなければ false */
export const isLongVideo = (seconds: unknown): boolean => typeof seconds === 'number' && seconds > 15 * 60

/** 15分を超える動画を上げられない理由。上げられるなら null */
export function longVideoProblem(longUploads: LongUploads): string | null {
  if (longUploads === 'allowed') return null
  return longUploads === 'eligible' ? '15分を超える動画は、チャンネルの電話番号の確認が済むまで上げられません。' : 'このチャンネルは YouTube の制限で、15分を超える動画を上げられません。15分以内に分けてください。'
}

/** 送るときに伝える種類。分からないものは、中身で判断してもらう */
export function uploadType(type: unknown): string {
  return typeof type === 'string' && /^video\/[\w.+-]{1,60}$/.test(type) ? type : 'application/octet-stream'
}

/** YouTube の動画の受け口の URL か。ほかの所へ通信させないために確かめる */
export function isUploadUrl(value: unknown, endpoints: string[]): value is string {
  if (typeof value !== 'string' || value.length > 4096 || !URL.canParse(value)) return false
  const url = new URL(value)
  return endpoints.includes(url.origin + url.pathname) && !url.username && !url.password && url.searchParams.has('upload_id')
}

export const isVideoId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(value)

export const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`

export const thumbnailUrl = (id: string): string => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

/** `PT1H2M3S` を秒にする。処理中の動画など、長さが分からなければ null */
export function parseDuration(value: string): number | null {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value)
  if (!m) return null
  const [days, hours, minutes, seconds] = m.slice(1).map((part) => Number(part ?? 0))
  return days * 86400 + hours * 3600 + minutes * 60 + seconds || null
}

/** 秒を `1:02:03` の形にする */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

const REJECTED: Record<string, string> = {
  length: '15分を超える動画です。チャンネルの電話番号を確認して上げ直すか、15分以内に分けてください。',
  duplicate: '同じ動画がチャンネルにあります。',
  copyright: '音楽などの権利で止められています。',
  claim: '音楽などの権利で止められています。',
  legal: '法律上の理由で止められています。',
  trademark: '商標の権利で止められています。',
  termsOfUse: 'YouTube の規約で止められています。',
  inappropriate: 'YouTube のルールで止められています。',
  uploaderAccountClosed: 'チャンネルが閉鎖されています。',
  uploaderAccountSuspended: 'チャンネルが停止されています。',
}

type RemoteState = { uploadStatus: string; privacy: string; reason: string | null; blockedIn: string[]; allowedIn: string[] | null; duration: string }

/** YouTube の返す状態を、このサイトで見せる状態にする。video が無ければ、YouTube に無い */
export function videoCondition(video: RemoteState | undefined): VideoCondition {
  if (!video || video.uploadStatus === 'deleted') return { state: 'missing' }
  if (video.uploadStatus === 'rejected') return { state: 'blocked', reason: REJECTED[video.reason ?? ''] ?? 'YouTube に止められています。' }
  if (video.uploadStatus === 'failed') return { state: 'failed', reason: '動画を読み込めませんでした。ファイルが壊れているか、対応していない形式です。' }
  if (video.blockedIn.includes('JP') || (video.allowedIn && !video.allowedIn.includes('JP'))) return { state: 'blocked', reason: '音楽などの権利で、日本では再生できません。' }
  if (video.privacy === 'private') return { state: 'blocked', reason: 'YouTube で非公開になっています。YouTube Studio で「限定公開」にすると見られます。' }
  return { state: video.uploadStatus === 'processed' ? 'ready' : 'processing' }
}

/** 再生できない動画か（直すか、差し替える必要がある） */
export const isTrouble = ({ state }: VideoCondition): boolean => state === 'blocked' || state === 'failed' || state === 'missing'

/** このサイトから見た状態。いまつないでいるチャンネルの動画でなければ、消すことも題名を変えることもできない */
export const siteVideoCondition = (record: { channelId: string }, video: (RemoteState & { channelId: string }) | undefined, channelId: string): VideoCondition =>
  record.channelId !== channelId || (video && video.channelId !== channelId) ? { state: 'other-channel' } : videoCondition(video)

/** 上げた直後は、YouTube の一覧に出るまで時間がかかることがある */
const LISTING_DELAY_MS = 60 * 60 * 1000

/** まだ待てば再生できるようになるか（処理中・状態が分からない・上げた直後で見つからない） */
export const isSettling = (condition: VideoCondition, uploadedAt: Date, now: Date): boolean =>
  condition.state === 'processing' || condition.state === 'unknown' || (condition.state === 'missing' && now.getTime() - uploadedAt.getTime() < LISTING_DELAY_MS)

/**
 * 保存先から移した動画の進み具合。移した動画でなければ null
 * @param used 元の動画をまだ使っている報告があるか（original）と、YouTube の動画が報告に付いているか（copy）
 */
export function moveStage(video: Pick<ManagedVideo, 'sourceUrl' | 'condition' | 'createdAt'>, used: { original: boolean; copy: boolean }, now: Date): MoveStage | null {
  if (!video.sourceUrl) return null
  const ready = video.condition.state === 'ready'
  if (used.original) return ready || isSettling(video.condition, video.createdAt, now) ? 'waiting' : 'kept'
  if (!used.copy) return null
  return ready ? 'switched' : isTrouble(video.condition) ? 'broken' : null
}

/** 報告を消す・報告から動画を外す前に、YouTube の動画がどうなるかを伝える文 */
export const removalNote = (state: 'none' | 'ready' | 'expired'): string =>
  state === 'ready' ? 'サイトから上げた動画は YouTube からも消えます' : 'YouTube とつながっていない間は、YouTube の動画は残ります'

/**
 * 報告の編集で、動画を外す前に伝える文。サイトに保存した動画も混ざるので、「消えます」は必ず書く。
 * 画面を開いている間につなぎ直されることもあるので、「残ります」とは言い切らない
 */
export const detachNote = (state: 'none' | 'ready' | 'expired', hasYouTubeVideo: boolean): string =>
  `外して保存すると、動画も消えます。元に戻せません。${hasYouTubeVideo && state !== 'ready' ? `${removalNote(state)}。` : ''}`

/** つなぐ操作の結果 */
export type ConnectResult = 'connected' | 'denied' | 'expired' | 'scope' | 'channel' | 'api' | 'failed'

const CONNECT_MESSAGES: Record<ConnectResult, string> = {
  connected: 'YouTube とつなぎました。活動報告で選んだ動画は、YouTube に限定公開で上がります。',
  denied: '接続を中止しました。',
  expired: '時間が経ちすぎました。もう一度「YouTube とつなぐ」を押してください。',
  scope: '権限のチェックが外れていました。もう一度つなぎ、YouTube の権限にチェックを入れてください。',
  channel: '選んだアカウントに YouTube のチャンネルがありません。チャンネルを作ってからつないでください。',
  api: 'Google の管理画面で「YouTube Data API v3」が有効になっていません。有効にしてからつないでください。',
  failed: 'YouTube とつなげませんでした。時間をおいてやり直してください。',
}

/** つなぐ操作の結果を、画面に出す文にする。知らない値なら null */
export function connectMessage(value: unknown): { ok: boolean; text: string } | null {
  if (typeof value !== 'string' || !Object.hasOwn(CONNECT_MESSAGES, value)) return null
  return { ok: value === 'connected', text: CONNECT_MESSAGES[value as ConnectResult] }
}

/** YouTube の上限（1日の上限か、短い時間に使いすぎたとき）で断られた理由 */
const LIMIT_REASONS = ['quotaExceeded', 'dailyLimitExceeded', 'uploadLimitExceeded', 'uploadRateLimitExceeded']

/** YouTube の上限で断られたか。待てば、また使える */
export const isLimitReason = (reason: string): boolean => LIMIT_REASONS.includes(reason)

/** YouTube が断った理由のうち、利用者が直せる・待てばよいもの。それ以外は null（一時的な不調として扱う） */
export function refusalMessage(status: number, reason: string): string | null {
  if (isLimitReason(reason)) return 'YouTube の1日の上限に達しました。明日やり直してください。'
  switch (reason) {
    case 'youtubeSignupRequired':
    case 'channelNotFound':
      return 'YouTube のチャンネルが見つかりません。チャンネルを作ってからつなぎ直してください。'
    case 'accessNotConfigured':
    case 'SERVICE_DISABLED':
      return 'Google の管理画面で「YouTube Data API v3」が有効になっていません。'
    case 'insufficientPermissions':
    case 'ACCESS_TOKEN_SCOPE_INSUFFICIENT':
      return 'YouTube の動画を操作する権限がありません。「動画の管理」でつなぎ直してください。'
    default:
      return status === 401 ? 'YouTube との接続が切れています。「動画の管理」でつなぎ直してください。' : null
  }
}
