// ローカル開発・E2E 用の、ストレージの代役。Supabase Storage・Cloudflare R2（S3 互換）・YouTube のうち、このアプリが使う操作だけを真似る。
// 使い方: node scripts/dev-storage.js   （ファイルは .dev-storage/ に保存される）
//
//   Supabase Storage  POST/DELETE /storage/v1/object/<バケット>/<パス>、GET /storage/v1/object/public/<バケット>/<パス>（avatars/top/ は色だけの絵を返す）
//   R2（S3 API）      /s3/<バケット>/<キー> への PutObject / DeleteObject / ListObjectsV2 / マルチパートアップロード一式。/s3/<バケット> への CreateBucket
//   R2（公開 URL）    GET /r2/<キー>
//   YouTube           /youtube/...（scripts/lib/dev-youtube.js）
//   曲の検索          /music/search（scripts/lib/dev-music.js）
//   スタジオの空き    /studios/...（scripts/lib/dev-studios.js）
//   通知の配信元      POST /push/<端末> で届いた通知を覚え、GET /push/<端末> で返す（中身は暗号のまま）
//
// 本番の R2 と同じく「マルチパートは最後以外すべて同じ大きさ・5MiB 以上」を検査する。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream'
import crypto from 'node:crypto'
import { searchDevMusic } from './lib/dev-music.js'
import { answerDevStudios } from './lib/dev-studios.js'
import { createDevYouTube } from './lib/dev-youtube.js'

const PORT = Number(process.env.DEV_STORAGE_PORT || 3901)
const ROOT = path.resolve(process.env.DEV_STORAGE_DIR || '.dev-storage')
const R2_BUCKET = process.env.R2_BUCKET_NAME || 'dev-videos'
const MIN_PART = 5 * 1024 * 1024

const TYPES = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
}

/** ROOT の外へ出ないパスにする */
function resolveInside(...segments) {
  const full = path.resolve(ROOT, ...segments)
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw Object.assign(new Error('bad path'), { status: 400 })
  return full
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** リクエスト本文をファイルへ流し込む（大きな動画でもメモリに載せない） */
function pipeToFile(req, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5')
    const out = fs.createWriteStream(file)
    req.on('data', (c) => hash.update(c))
    req.pipe(out)
    out.on('finish', () => resolve(hash.digest('hex')))
    out.on('error', reject)
    req.on('error', reject)
  })
}

function send(res, status, body = '', headers = {}) {
  res.writeHead(status, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers })
  res.end(body)
}

/** 受け取った名前を XML に入れるとき、記号をタグとして読ませない */
const esc = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const xml = (res, status, body) => send(res, status, `<?xml version="1.0" encoding="UTF-8"?>${body}`, { 'Content-Type': 'application/xml' })
const s3Error = (res, status, code, message) => xml(res, status, `<Error><Code>${code}</Code><Message>${message}</Message></Error>`)

/**
 * ファイルを返す。先に開いてから答えを決める。
 * 有るかどうかを確かめてから開くと、その間に消されたとき（テストの後片付けなど）に「無い」と答えられず、通信が切れてしまう
 */
async function serveFile(req, res, file) {
  const handle = await fs.promises.open(file).catch(() => null)
  const stat = await handle?.stat()
  if (!stat?.isFile()) {
    await handle?.close()
    return send(res, 404, 'not found')
  }
  const size = stat.size
  // 読み終わっても、途中で相手が切っても、開いたファイルは閉じられる
  const stream = (range) => pipeline(handle.createReadStream(range), res, () => {})
  const headers = {
    ...CORS,
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start >= size || start > end) {
      await handle.close()
      return send(res, 416, '', { 'Content-Range': `bytes */${size}` })
    }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 })
    return stream({ start, end })
  }
  res.writeHead(200, { ...headers, 'Content-Length': size })
  stream()
}

/** multipart/form-data から、最初のファイル部分を取り出す（supabase-js が Blob を送るときの形） */
function extractMultipartFile(body, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType)
  if (!boundary) return body
  const delimiter = Buffer.from(`--${boundary[1] || boundary[2]}`)
  let first = null
  let pos = body.indexOf(delimiter)
  while (pos !== -1) {
    const next = body.indexOf(delimiter, pos + delimiter.length)
    if (next === -1) break
    const part = body.subarray(pos + delimiter.length + 2, next - 2)
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd !== -1) {
      const content = part.subarray(headerEnd + 4)
      if (/filename=/.test(part.subarray(0, headerEnd).toString())) return content
      first ??= content
    }
    pos = next
  }
  return first ?? body
}

async function handleSupabase(req, res, rest) {
  if (rest[0] === 'public' && (req.method === 'GET' || req.method === 'HEAD')) {
    // ログイン前のトップの写真（top/red-….webp）。人の写真はリポジトリに入れないので、名前の色の絵で代わりをする
    const color = rest[1] === 'avatars' && rest[2] === 'top' && /^[a-z]+/.exec(rest[3] ?? '')?.[0]
    if (color) return send(res, 200, `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="${color}"/></svg>`, { 'Content-Type': 'image/svg+xml' })
    return serveFile(req, res, resolveInside('supabase', ...rest.slice(1)))
  }
  if (req.method === 'POST' || req.method === 'PUT') {
    const file = resolveInside('supabase', ...rest)
    const body = await readBody(req)
    const contentType = req.headers['content-type'] || ''
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, contentType.startsWith('multipart/form-data') ? extractMultipartFile(body, contentType) : body)
    return send(res, 200, JSON.stringify({ Key: rest.join('/'), Id: crypto.randomUUID() }), { 'Content-Type': 'application/json' })
  }
  if (req.method === 'DELETE') {
    const { prefixes = [] } = JSON.parse((await readBody(req)).toString() || '{}')
    for (const p of prefixes) fs.rmSync(resolveInside('supabase', rest[0], p), { force: true })
    return send(res, 200, JSON.stringify(prefixes.map((name) => ({ name }))), { 'Content-Type': 'application/json' })
  }
  send(res, 405, 'method not allowed')
}

const uploadDir = (uploadId) => resolveInside('multipart', uploadId.replace(/[^a-zA-Z0-9-]/g, ''))
const listParts = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /^\d+$/.test(f)).map(Number).sort((a, b) => a - b)
        .map((n) => ({ n, size: fs.statSync(path.join(dir, String(n))).size, etag: fs.readFileSync(path.join(dir, `${n}.etag`), 'utf8') }))
    : []

/** バケットの中の一覧（ListObjectsV2）。代役なので、1回で全部返す */
function listObjects(res, bucket, prefix) {
  const root = resolveInside('r2', bucket)
  const files = fs.existsSync(root) ? fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()) : []
  const contents = files
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter((key) => key.startsWith(prefix))
    .sort()
    .map((key) => `<Contents><Key>${esc(key)}</Key><Size>${fs.statSync(path.join(root, key)).size}</Size></Contents>`)
  return xml(res, 200, `<ListBucketResult><Name>${esc(bucket)}</Name><Prefix>${esc(prefix)}</Prefix><KeyCount>${contents.length}</KeyCount><IsTruncated>false</IsTruncated>${contents.join('')}</ListBucketResult>`)
}

async function handleS3(req, res, rest, query) {
  const [bucket, ...keyParts] = rest
  const key = keyParts.join('/')
  if (bucket && !key && req.method === 'PUT') {
    if (fs.existsSync(resolveInside('r2', bucket))) return s3Error(res, 409, 'BucketConflict', 'Bucket name already exists.')
    fs.mkdirSync(resolveInside('r2', bucket), { recursive: true })
    return send(res, 200)
  }
  // 動画のバケットは、最初からあるものとして扱う
  if (bucket && bucket !== R2_BUCKET && !fs.existsSync(resolveInside('r2', bucket))) return s3Error(res, 404, 'NoSuchBucket', 'The specified bucket does not exist.')
  if (bucket && !key && req.method === 'GET' && query.get('list-type') === '2') return listObjects(res, bucket, query.get('prefix') ?? '')
  if (!bucket || !key) return s3Error(res, 400, 'InvalidRequest', 'bucket and key are required')
  const object = resolveInside('r2', bucket, key)
  const uploadId = query.get('uploadId')

  if (req.method === 'POST' && query.has('uploads')) {
    const id = crypto.randomUUID()
    fs.mkdirSync(uploadDir(id), { recursive: true })
    fs.writeFileSync(path.join(uploadDir(id), 'key'), `${bucket}/${key}`)
    return xml(res, 200, `<InitiateMultipartUploadResult><Bucket>${esc(bucket)}</Bucket><Key>${esc(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`)
  }

  if (uploadId) {
    const dir = uploadDir(uploadId)
    if (!fs.existsSync(dir) || fs.readFileSync(path.join(dir, 'key'), 'utf8') !== `${bucket}/${key}`) {
      return s3Error(res, 404, 'NoSuchUpload', 'The specified multipart upload does not exist.')
    }
    if (req.method === 'PUT') {
      const n = Number(query.get('partNumber'))
      if (!Number.isInteger(n) || n < 1 || n > 10000) return s3Error(res, 400, 'InvalidArgument', 'partNumber must be 1-10000')
      const etag = await pipeToFile(req, path.join(dir, String(n)))
      fs.writeFileSync(path.join(dir, `${n}.etag`), etag)
      return send(res, 200, '', { ETag: `"${etag}"` })
    }
    if (req.method === 'GET') {
      const parts = listParts(dir)
        .map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>"${p.etag}"</ETag><Size>${p.size}</Size><LastModified>${new Date().toISOString()}</LastModified></Part>`)
        .join('')
      return xml(res, 200, `<ListPartsResult><Bucket>${esc(bucket)}</Bucket><Key>${esc(key)}</Key><UploadId>${esc(uploadId)}</UploadId><IsTruncated>false</IsTruncated>${parts}</ListPartsResult>`)
    }
    if (req.method === 'POST') {
      const requested = [...(await readBody(req)).toString().matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map((m) => Number(m[1]))
      const stored = new Map(listParts(dir).map((p) => [p.n, p]))
      if (requested.length === 0 || requested.some((n) => !stored.has(n))) return s3Error(res, 400, 'InvalidPart', 'One or more of the specified parts could not be found.')
      const sizes = requested.map((n) => stored.get(n).size)
      const body = sizes.slice(0, -1)
      if (body.some((s) => s < MIN_PART)) return s3Error(res, 400, 'EntityTooSmall', 'Your proposed upload is smaller than the minimum allowed object size.')
      if (body.some((s) => s !== body[0])) return s3Error(res, 400, 'InvalidPart', 'All non-trailing parts must have the same length.')
      fs.mkdirSync(path.dirname(object), { recursive: true })
      const out = fs.openSync(object, 'w')
      for (const n of requested) fs.writeSync(out, fs.readFileSync(path.join(dir, String(n))))
      fs.closeSync(out)
      fs.rmSync(dir, { recursive: true, force: true })
      return xml(res, 200, `<CompleteMultipartUploadResult><Location>http://localhost:${PORT}/s3/${esc(bucket)}/${esc(key)}</Location><Bucket>${esc(bucket)}</Bucket><Key>${esc(key)}</Key><ETag>"${crypto.randomUUID()}-${requested.length}"</ETag></CompleteMultipartUploadResult>`)
    }
    if (req.method === 'DELETE') {
      fs.rmSync(dir, { recursive: true, force: true })
      return send(res, 204)
    }
  }

  if (req.method === 'PUT') {
    const etag = await pipeToFile(req, object)
    return send(res, 200, '', { ETag: `"${etag}"` })
  }
  if (req.method === 'DELETE') {
    fs.rmSync(object, { force: true })
    return send(res, 204)
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveFile(req, res, object)
  s3Error(res, 405, 'MethodNotAllowed', 'not supported by dev-storage')
}

const handleYouTube = createDevYouTube(`http://localhost:${PORT}/youtube`)

/** 端末ごとの、届いた通知（動いている間だけ覚える） */
const pushes = new Map()

async function handlePush(req, res, device) {
  const received = pushes.get(device) ?? []
  if (req.method === 'GET') return send(res, 200, JSON.stringify(received), { 'Content-Type': 'application/json' })
  // 本物と同じく、送り主の証明が無いものは断る
  if (!/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/.test(req.headers.authorization ?? '')) return send(res, 401, 'no vapid')
  const body = await readBody(req)
  pushes.set(device, [...received, body.toString('base64url')])
  send(res, 201)
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`)
    // YouTube は、どのサイトから送れるかを細かく見るので、CORS も自分で返す
    if (url.pathname.startsWith('/youtube/')) return await handleYouTube(req, res, url)
    if (req.method === 'OPTIONS') return send(res, 204)
    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (segments[0] === 'storage' && segments[1] === 'v1' && segments[2] === 'object') return await handleSupabase(req, res, segments.slice(3))
    if (segments[0] === 'push' && segments[1]) return await handlePush(req, res, segments[1])
    if (url.pathname === '/music/search') {
      const { status, body } = searchDevMusic(url)
      return send(res, status, body, { 'Content-Type': 'text/javascript; charset=utf-8' })
    }
    if (segments[0] === 'studios') {
      const { status, body, headers } = answerDevStudios(req, url, (await readBody(req)).toString())
      return send(res, status, body, headers)
    }
    if (segments[0] === 's3') return await handleS3(req, res, segments.slice(1), url.searchParams)
    if (segments[0] === 'r2' && (req.method === 'GET' || req.method === 'HEAD')) return await serveFile(req, res, resolveInside('r2', R2_BUCKET, ...segments.slice(1)))
    send(res, 404, 'not found')
  } catch (err) {
    // 詳しい内容は端末に出す（応答には載せない）
    console.error(err)
    send(res, err.status || 500, 'dev-storage error')
  }
})

server.listen(PORT, () => console.log(`dev-storage: http://localhost:${PORT} （保存先 ${ROOT}）`))
