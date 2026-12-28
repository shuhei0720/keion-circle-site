// YouTube Data API と、Google の認証（OAuth）への通信。
// 動画のデータはここを通らない（ブラウザが、startUpload の返す URL へ直接送る）。

/** 上げる・直す・消す・一覧の全部ができる、いちばん狭い権限 */
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'

const TIMEOUT_MS = 15_000
const CHUNK_TIMEOUT_MS = 60_000

/** 更新用の鍵が使えなくなった（取り消された・期限が切れた）。つなぎ直しが要る */
export class YouTubeDisconnectedError extends Error {}

/** YouTube が断った。reason は YouTube の返す理由（quotaExceeded、videoNotFound など） */
export class YouTubeApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string
  ) {
    super(`YouTube API ${status} ${reason}`)
  }
}

type Endpoints = { consent: string; token: string; revoke: string; api: string; upload: string; thumbnail: string; stills: string }

/** 開発・テストの代役（scripts/dev-storage.js）。間違って本番に設定しても、この端末以外は指せない */
function devEndpoint(): string | null {
  const dev = process.env.YOUTUBE_DEV_ENDPOINT
  return dev && ['localhost', '127.0.0.1'].includes(new URL(dev).hostname) ? dev : null
}

function endpoints(): Endpoints {
  const dev = devEndpoint()
  if (dev) {
    return {
      consent: `${dev}/consent`,
      token: `${dev}/token`,
      revoke: `${dev}/revoke`,
      api: `${dev}/v3`,
      upload: `${dev}/upload/v3/videos`,
      thumbnail: `${dev}/upload/v3/thumbnails/set`,
      stills: `${dev}/vi`,
    }
  }
  return {
    consent: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    revoke: 'https://oauth2.googleapis.com/revoke',
    api: 'https://www.googleapis.com/youtube/v3',
    upload: 'https://www.googleapis.com/upload/youtube/v3/videos',
    thumbnail: 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set',
    stills: 'https://i.ytimg.com/vi',
  }
}

/** 動画を受け付ける場所。ブラウザから受け取った送信用 URL が、YouTube のものかを確かめるのに使う */
export function uploadEndpoints(): string[] {
  const { upload } = endpoints()
  // YouTube は、頼んだ先とは別の名前の受け口を返すことがある
  return devEndpoint() ? [upload] : [upload, 'https://youtube.googleapis.com/upload/youtube/v3/videos']
}

const clientId = () => process.env.GOOGLE_CLIENT_ID ?? ''
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET ?? ''

// ---------- つなぐ ----------

/** 許可を求める Google の画面の URL */
export function consentUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPE,
    access_type: 'offline',
    // 毎回チャンネルを選ばせる。consent を付けないと、2回目から更新用の鍵が返らない
    prompt: 'consent select_account',
    state,
  })
  return `${endpoints().consent}?${params}`
}

type TokenResponse = { access_token?: string; refresh_token?: string; scope?: string; error?: string }

async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const response = await fetch(endpoints().token, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  const data = ((await response.json().catch(() => null)) ?? {}) as TokenResponse
  if (data.error === 'invalid_grant') throw new YouTubeDisconnectedError('invalid_grant')
  if (!response.ok) throw new YouTubeApiError(response.status, data.error ?? 'token')
  return data
}

/** 許可の画面から戻ってきた合い言葉を、鍵に換える */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string | null; scopes: string[] }> {
  const data = await requestToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri })
  return { accessToken: data.access_token ?? '', refreshToken: data.refresh_token ?? null, scopes: (data.scope ?? '').split(' ') }
}

/** 更新用の鍵から、1時間だけ使える鍵を作る */
export async function refreshAccessToken(refreshToken: string): Promise<string> {
  const { access_token: token } = await requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken })
  if (!token) throw new YouTubeApiError(502, 'token')
  return token
}

/** 許可を取り消す（接続を切るとき） */
export async function revokeToken(token: string): Promise<void> {
  const response = await fetch(endpoints().revoke, { method: 'POST', body: new URLSearchParams({ token }), signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
  if (!response.ok) throw new YouTubeApiError(response.status, 'revoke')
}

// ---------- 動画 ----------

async function call(token: string, url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init.body === undefined ? {} : { 'Content-Type': 'application/json; charset=UTF-8' }), ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  if (response.ok) return response
  throw await refusalOf(response)
}

/** 断られた理由を読み取る */
async function refusalOf(response: Response): Promise<YouTubeApiError> {
  const data = (await response.json().catch(() => null)) as { error?: { errors?: { reason?: string }[]; status?: string } } | null
  return new YouTubeApiError(response.status, data?.error?.errors?.[0]?.reason ?? data?.error?.status ?? 'unknown')
}

const apiUrl = (path: string, params: Record<string, string>) => `${endpoints().api}/${path}?${new URLSearchParams(params)}`

/** 15分を超える動画を上げられるか。eligible は、電話番号の確認が済めば上げられる。disallowed は、YouTube の制限で上げられない */
export type LongUploads = 'allowed' | 'eligible' | 'disallowed'

type OwnChannel = { id: string; title: string; uploadsPlaylistId: string | null; longUploads: LongUploads }

/** 鍵の持ち主のチャンネル。チャンネルを作っていなければ null */
export async function getOwnChannel(token: string): Promise<OwnChannel | null> {
  const response = await call(token, apiUrl('channels', { part: 'snippet,contentDetails,status', mine: 'true' }))
  const data = (await response.json()) as {
    items?: { id: string; snippet?: { title?: string }; contentDetails?: { relatedPlaylists?: { uploads?: string } }; status?: { longUploadsStatus?: string } }[]
  }
  const channel = data.items?.[0]
  if (!channel) return null
  const status = channel.status?.longUploadsStatus
  return {
    id: channel.id,
    title: channel.snippet?.title ?? '',
    uploadsPlaylistId: channel.contentDetails?.relatedPlaylists?.uploads ?? null,
    // 知らない値なら、上げられるとみなす（上げられる動画まで止めないため）
    longUploads: status === 'eligible' || status === 'disallowed' ? status : 'allowed',
  }
}

/** 検索の答えの題名は、記号が HTML の書き方（&amp; など）になっている */
const HTML_SIGNS: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }
const plainText = (text: string | undefined) => (text ?? '').replace(/&(?:amp|lt|gt|quot|#39);/g, (sign) => HTML_SIGNS[sign])

/**
 * 言葉で、YouTube 全体から動画を探す（5本まで）。1日100回までで、動画を上げる回数とは別に数えられる。
 * @param key 探すためだけの API キーか、つないだチャンネルの鍵
 */
export async function searchVideos(q: string, key: { apiKey: string } | { token: string }): Promise<{ id: string; title: string; channel: string }[]> {
  const response = await fetch(apiUrl('search', { part: 'snippet', q, type: 'video', maxResults: '5' }), {
    // 鍵は URL に入れない（通信の記録に残るため）
    headers: 'token' in key ? { Authorization: `Bearer ${key.token}` } : { 'X-Goog-Api-Key': key.apiKey },
    signal: AbortSignal.timeout(8000),
    cache: 'no-store',
  })
  if (!response.ok) throw await refusalOf(response)
  const data = (await response.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }[] }
  return (data.items ?? []).flatMap(({ id, snippet }) => (/^[\w-]{6,20}$/.test(id?.videoId ?? '') ? [{ id: id!.videoId!, title: plainText(snippet?.title), channel: plainText(snippet?.channelTitle) }] : []))
}

/** 動画に付ける情報 */
export type VideoText = { title: string; description: string; tags: string[] }

/** 音楽 */
const CATEGORY_ID = '10'

const snippetOf = (text: VideoText) => ({ ...text, categoryId: CATEGORY_ID, defaultLanguage: 'ja' })

/**
 * 限定公開の動画の受け口を作り、データを送る URL を返す。
 * @param origin 送るブラウザが開いているサイト。これを伝えておかないと、ブラウザから送れない。サーバーから送るときは省く
 */
export async function startUpload(token: string, video: { text: VideoText; size: number; type: string; origin?: string }): Promise<string> {
  const params = new URLSearchParams({ uploadType: 'resumable', part: 'snippet,status', notifySubscribers: 'false' })
  const response = await call(token, `${endpoints().upload}?${params}`, {
    method: 'POST',
    body: {
      snippet: snippetOf(video.text),
      // privacyStatus を省くと「公開」になる
      status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false, embeddable: true },
    },
    headers: { ...(video.origin ? { Origin: video.origin } : {}), 'X-Upload-Content-Length': String(video.size), 'X-Upload-Content-Type': video.type },
  })
  const location = response.headers.get('location')
  if (!location) throw new YouTubeApiError(502, 'noUploadUrl')
  return location
}

export type UploadState = { state: 'sending'; next: number } | { state: 'done'; videoId: string } | { state: 'gone' }

/** 送りかけの動画が、どこまで届いているか */
export async function getUploadState(uploadUrl: string, size: number): Promise<UploadState> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes */${size}` },
    body: '',
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  return readUploadState(response)
}

/** 途中までのデータを送る（サーバーから送るとき）。最後以外は 256KiB の倍数にする */
export async function sendChunk(uploadUrl: string, chunk: { start: number; size: number; type: string; body: Uint8Array<ArrayBuffer> }): Promise<UploadState> {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes ${chunk.start}-${chunk.start + chunk.body.byteLength - 1}/${chunk.size}`, 'Content-Type': chunk.type },
    body: chunk.body,
    redirect: 'manual',
    signal: AbortSignal.timeout(CHUNK_TIMEOUT_MS),
    cache: 'no-store',
  })
  return readUploadState(response)
}

async function readUploadState(response: Response): Promise<UploadState> {
  if (response.status === 308) {
    // Range が無いのは、まだ1バイトも届いていないとき
    const last = /^bytes=0-(\d+)$/.exec(response.headers.get('range') ?? '')
    return { state: 'sending', next: last ? Number(last[1]) + 1 : 0 }
  }
  if (response.ok) {
    const { id } = (await response.json()) as { id?: string }
    if (id) return { state: 'done', videoId: id }
    throw new YouTubeApiError(response.status, 'noVideoId')
  }
  if (response.status === 404 || response.status === 410) return { state: 'gone' }
  throw await refusalOf(response)
}

export type RemoteVideo = {
  id: string
  channelId: string
  title: string
  tags: string[]
  publishedAt: string | null
  uploadStatus: string
  /** unlisted（限定公開）・public・private */
  privacy: string
  /** 断られた・処理に失敗した理由 */
  reason: string | null
  /** ISO 8601 の長さ（PT1H2M3S）。処理が終わるまでは空 */
  duration: string
  /** 再生できない国 */
  blockedIn: string[]
  /** これ以外の国では再生できない。制限が無ければ null */
  allowedIn: string[] | null
}

type VideoResource = {
  id: string
  snippet?: { channelId?: string; title?: string; tags?: string[]; publishedAt?: string }
  status?: { uploadStatus?: string; privacyStatus?: string; rejectionReason?: string; failureReason?: string }
  contentDetails?: { duration?: string; regionRestriction?: { blocked?: string[]; allowed?: string[] } }
}

/** 動画の情報。YouTube に無いものは、結果に入らない */
export async function getVideos(token: string, ids: string[]): Promise<RemoteVideo[]> {
  // 1回に聞けるのは50本まで
  const groups = Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, (i + 1) * 50))
  const pages = await Promise.all(
    groups.map(async (group) => {
      const response = await call(token, apiUrl('videos', { part: 'snippet,status,contentDetails', id: group.join(','), maxResults: '50' }))
      return ((await response.json()) as { items?: VideoResource[] }).items ?? []
    })
  )
  return pages.flat().map(({ id, snippet, status, contentDetails }) => ({
    id,
    channelId: snippet?.channelId ?? '',
    tags: snippet?.tags ?? [],
    title: snippet?.title ?? '',
    publishedAt: snippet?.publishedAt ?? null,
    uploadStatus: status?.uploadStatus ?? '',
    privacy: status?.privacyStatus ?? '',
    reason: status?.rejectionReason ?? status?.failureReason ?? null,
    duration: contentDetails?.duration ?? '',
    blockedIn: contentDetails?.regionRestriction?.blocked ?? [],
    allowedIn: contentDetails?.regionRestriction?.allowed ?? null,
  }))
}

/** チャンネルに上げた動画の ID（新しい順に50本） */
export async function listRecentUploads(token: string, uploadsPlaylistId: string): Promise<string[]> {
  try {
    const response = await call(token, apiUrl('playlistItems', { part: 'contentDetails', playlistId: uploadsPlaylistId, maxResults: '50' }))
    const { items = [] } = (await response.json()) as { items?: { contentDetails?: { videoId?: string } }[] }
    return items.map((item) => item.contentDetails?.videoId).filter((id): id is string => Boolean(id))
  } catch (err) {
    // 1本も上げていないチャンネルには、一覧そのものが無い
    if (err instanceof YouTubeApiError && err.status === 404) return []
    throw err
  }
}

export async function updateVideoText(token: string, id: string, text: VideoText): Promise<void> {
  await call(token, apiUrl('videos', { part: 'snippet' }), { method: 'PUT', body: { id, snippet: snippetOf(text) } })
}

/** 動画を消す。もう無ければ、消えたものとして終える */
export async function deleteVideo(token: string, id: string): Promise<void> {
  try {
    await call(token, apiUrl('videos', { id }), { method: 'DELETE' })
  } catch (err) {
    if (!(err instanceof YouTubeApiError && err.status === 404)) throw err
  }
}

// ---------- サムネ ----------

/** 動画にサムネを付ける。前のサムネは置き換わる */
export async function setThumbnail(token: string, id: string, jpeg: Uint8Array<ArrayBuffer>): Promise<void> {
  const response = await fetch(`${endpoints().thumbnail}?${new URLSearchParams({ videoId: id, uploadType: 'media' })}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
    body: jpeg,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!response.ok) throw await refusalOf(response)
}

/** YouTube が処理のあとに作る、動画の途中の3コマ。処理が終わるまでは空 */
export async function getStills(id: string): Promise<Uint8Array<ArrayBuffer>[]> {
  // 小さい動画には、大きいコマ（maxres）が無い
  for (const size of ['maxres', 'hq']) {
    const stills = await Promise.all(
      [1, 2, 3].map(async (number) => {
        const response = await fetch(`${endpoints().stills}/${id}/${size}${number}.jpg`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' })
        if (response.ok) return new Uint8Array(await response.arrayBuffer())
        // 混んでいるだけのときに、小さいコマで済ませない
        if (response.status !== 404) throw new YouTubeApiError(response.status, 'still')
        return null
      })
    )
    const found = stills.filter((still) => still !== null)
    if (found.length > 0) return found
  }
  return []
}
