// ローカル開発・E2E 用の、YouTube と Google の認証の代役。このアプリが使う操作だけを真似る（scripts/dev-storage.js から使う）。
// 上げた動画の中身は捨て、大きさだけを数える。内容は、代役を止めると消える。
//
//   GET  /youtube/consent                許可の画面（すぐに許可して戻る）
//   POST /youtube/token・/revoke         鍵の発行・取り消し
//   /youtube/v3/channels|playlistItems|videos|search（search は、探した言葉を題名にした動画を返す）
//   POST・PUT /youtube/upload/v3/videos  再開できるアップロード
//   POST /youtube/upload/v3/thumbnails/set  サムネを付ける
//   GET  /youtube/vi/<動画>/<名前>.jpg   動画の途中のコマ（YouTube が処理のあとに作るもの）
//   GET  /youtube/dev/videos             いまある動画（テストで確かめる用）
//   GET  /youtube/dev/thumbnails/<動画>  付けたサムネ（テストで確かめる用）
//   POST /youtube/dev/refuse/<動画>      次の1回だけ、サムネを1日の上限で断る（テスト用）
//   POST /youtube/dev/revoke             鍵をすべて無効にする（テスト用）
//   POST /youtube/dev/long-uploads/<値>  15分を超える動画を上げられるか（allowed・eligible など。テスト用）
import crypto from 'node:crypto'
import sharp from 'sharp'

const CHANNEL = { id: 'UCdevchannel0000000000000', title: '開発用チャンネル' }
/** これを名前に含むファイルは、1回目の送信を途中で切る（続きから送れるかを試すため） */
const CUT_ONCE = 'cut-once'
/** これを名前に含むファイルは、上げたあとの1回目だけ、目印のタグが無い形で返す（本物は、出そろうまで少しかかることがある） */
const BARE_ONCE = 'bare-once'

/** @param {string} base 自分の URL（末尾の / なし） */
export function createDevYouTube(base) {
  /** 許可の合い言葉と鍵。値は使わないので、あるかどうかだけを見る */
  const codes = new Set()
  const refreshTokens = new Set()
  const accessTokens = new Set()
  const videos = new Map()
  const uploads = new Map()
  const thumbnails = new Map()
  /** 次に聞かれた1回だけ、タグの無い形で返す動画 */
  const bare = new Set()
  /** 次の1回だけ、サムネを断る動画 */
  const refused = new Set()
  let longUploadsStatus = 'allowed'

  const token = (prefix) => `${prefix}-${crypto.randomBytes(12).toString('hex')}`

  function json(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers })
    res.end(body === null ? '' : JSON.stringify(body))
  }
  const refuse = (res, status, reason, headers) => json(res, status, { error: { code: status, errors: [{ reason }] } }, headers)

  async function readBytes(req) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    return Buffer.concat(chunks)
  }
  const readText = async (req) => (await readBytes(req)).toString()

  async function issueTokens(req, res) {
    const params = new URLSearchParams(await readText(req))
    const access = token('access')
    if (params.get('grant_type') === 'refresh_token') {
      if (!refreshTokens.has(params.get('refresh_token'))) return json(res, 400, { error: 'invalid_grant' })
      accessTokens.add(access)
      return json(res, 200, { access_token: access, expires_in: 3599 })
    }
    if (!codes.delete(params.get('code'))) return json(res, 400, { error: 'invalid_grant' })
    const refresh = token('refresh')
    refreshTokens.add(refresh)
    accessTokens.add(access)
    return json(res, 200, { access_token: access, refresh_token: refresh, scope: 'https://www.googleapis.com/auth/youtube.force-ssl', expires_in: 3599 })
  }

  /** 送り先が、受け口を作ったときに伝えたサイトのときだけ、ブラウザに応答を読ませる（本物と同じ） */
  const corsFor = (upload) => (upload?.origin ? { 'Access-Control-Allow-Origin': upload.origin, 'Access-Control-Expose-Headers': 'Content-Length, Content-Type' } : {})

  async function handleUpload(req, res, url) {
    if (req.method === 'OPTIONS') {
      res.writeHead(200, { 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Methods': 'POST,PUT', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? '' })
      return res.end()
    }
    if (req.method === 'POST') {
      if (!authorized(req)) return refuse(res, 401, 'authError')
      const { snippet, status } = JSON.parse(await readText(req))
      const id = token('up')
      uploads.set(id, { snippet, status, size: Number(req.headers['x-upload-content-length']), received: 0, origin: req.headers.origin, cut: String(snippet?.title).includes(CUT_ONCE), video: null })
      return json(res, 200, null, { Location: `${base}/upload/v3/videos?uploadType=resumable&upload_id=${id}` })
    }
    const upload = uploads.get(url.searchParams.get('upload_id'))
    const cors = corsFor(upload)
    if (req.method !== 'PUT' || !upload) return refuse(res, 404, 'notFound', cors)
    const range = /^bytes (?:(\d+)-\d+|\*)\/(\d+)$/.exec(req.headers['content-range'] ?? '')
    // 「どこまで届いたか」の問い合わせでないとき
    if (!upload.video && (!range || range[1] !== undefined)) {
      if (Number(range?.[1] ?? 0) !== upload.received) return refuse(res, 400, 'invalidContentRange', cors)
      for await (const chunk of req) {
        upload.received += chunk.length
        if (upload.cut) {
          upload.cut = false
          return res.destroy()
        }
      }
    }
    if (upload.received < upload.size) {
      res.writeHead(308, { ...cors, ...(upload.received > 0 ? { Range: `bytes=0-${upload.received - 1}` } : {}) })
      return res.end()
    }
    if (!upload.video) {
      upload.video = {
        id: crypto.randomBytes(8).toString('base64url').slice(0, 11),
        snippet: { ...upload.snippet, channelId: CHANNEL.id, publishedAt: new Date().toISOString() },
        status: { ...upload.status, uploadStatus: 'processed' },
        contentDetails: { duration: 'PT1M5S' },
      }
      videos.set(upload.video.id, upload.video)
      if (String(upload.snippet?.title).includes(BARE_ONCE)) bare.add(upload.video.id)
    }
    return json(res, 200, upload.video, cors)
  }

  async function setThumbnail(req, res, url) {
    if (!authorized(req)) return refuse(res, 401, 'authError')
    const id = url.searchParams.get('videoId')
    if (!videos.has(id)) return refuse(res, 404, 'videoNotFound')
    const bytes = await readBytes(req)
    if (refused.delete(id)) return refuse(res, 403, 'quotaExceeded')
    thumbnails.set(id, bytes)
    return json(res, 200, { items: [{}] })
  }

  /** 3つのコマ。番号ごとに色の違う、市松模様の絵にする */
  async function sendStill(res, id, name) {
    const number = /^maxres([1-3])\.jpg$/.exec(name)?.[1]
    if (!number || !videos.has(id)) return refuse(res, 404, 'notFound')
    const colors = { 1: '#c33', 2: '#3a3', 3: '#36c' }
    const cells = Array.from({ length: 72 }, (_, i) => `<rect x="${(i % 12) * 107}" y="${Math.floor(i / 12) * 120 + ((i % 2) * 60)}" width="53" height="60" fill="${colors[number]}"/>`).join('')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#ddd"/>${cells}</svg>`
    return sendJpeg(res, await sharp(Buffer.from(svg)).jpeg().toBuffer())
  }

  function sendJpeg(res, bytes) {
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': bytes.length })
    res.end(bytes)
  }

  const authorized = (req) => accessTokens.has((req.headers.authorization ?? '').replace('Bearer ', ''))

  async function handleApi(req, res, url, resource) {
    if (!authorized(req)) return refuse(res, 401, 'authError')
    if (resource === 'channels') return json(res, 200, { items: [{ id: CHANNEL.id, snippet: { title: CHANNEL.title }, contentDetails: { relatedPlaylists: { uploads: 'UUdev' } }, status: { longUploadsStatus } }] })
    if (resource === 'playlistItems') return json(res, 200, { items: [...videos.keys()].reverse().slice(0, 50).map((videoId) => ({ contentDetails: { videoId } })) })
    if (resource === 'search') {
      const q = url.searchParams.get('q')
      const items = ['公式', 'ライブ'].map((kind, index) => ({ id: { videoId: `devsearch0${index}` }, snippet: { title: `${q} &amp; ${kind}`, channelTitle: CHANNEL.title } }))
      return json(res, 200, { items })
    }
    if (resource !== 'videos') return refuse(res, 404, 'notFound')
    if (req.method === 'PUT') {
      const { id, snippet } = JSON.parse(await readText(req))
      const video = videos.get(id)
      if (!video) return refuse(res, 404, 'videoNotFound')
      video.snippet = { ...video.snippet, ...snippet }
      return json(res, 200, video)
    }
    const ids = (url.searchParams.get('id') ?? '').split(',')
    if (req.method === 'DELETE') return videos.delete(ids[0]) ? json(res, 204, null) : refuse(res, 404, 'videoNotFound')
    const view = (video) => (bare.delete(video.id) ? { ...video, snippet: { ...video.snippet, tags: undefined } } : video)
    return json(res, 200, { items: ids.filter((id) => videos.has(id)).map((id) => view(videos.get(id))) })
  }

  return async function handle(req, res, url) {
    const path = url.pathname.replace('/youtube/', '')
    if (path === 'consent') {
      const code = token('code')
      codes.add(code)
      const back = new URL(url.searchParams.get('redirect_uri'))
      // 開発用の代役なので、この端末のサイトへだけ戻す
      if (!['localhost', '127.0.0.1'].includes(back.hostname)) return refuse(res, 400, 'redirect_uri_mismatch')
      back.searchParams.set('code', code)
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      res.writeHead(302, { Location: back.toString() })
      return res.end()
    }
    if (path === 'token') return issueTokens(req, res)
    if (path === 'revoke') {
      refreshTokens.delete(new URLSearchParams(await readText(req)).get('token'))
      return json(res, 200, {})
    }
    if (path === 'upload/v3/videos') return handleUpload(req, res, url)
    if (path === 'upload/v3/thumbnails/set' && req.method === 'POST') return setThumbnail(req, res, url)
    if (path.startsWith('vi/')) return sendStill(res, ...path.split('/').slice(1))
    if (path.startsWith('dev/thumbnails/')) {
      const bytes = thumbnails.get(path.split('/').at(-1))
      return bytes ? sendJpeg(res, bytes) : refuse(res, 404, 'notFound')
    }
    if (path.startsWith('dev/refuse/') && req.method === 'POST') {
      refused.add(path.split('/').at(-1))
      return json(res, 200, {})
    }
    if (path === 'dev/videos') return json(res, 200, [...videos.values()])
    if (path === 'dev/revoke' && req.method === 'POST') {
      refreshTokens.clear()
      return json(res, 200, {})
    }
    if (path.startsWith('dev/long-uploads/') && req.method === 'POST') {
      longUploadsStatus = path.split('/').at(-1)
      return json(res, 200, {})
    }
    if (path.startsWith('v3/')) return handleApi(req, res, url, path.slice(3))
    return refuse(res, 404, 'notFound')
  }
}
