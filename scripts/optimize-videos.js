// すでに保存されている動画を、再生しやすい形（720p・H.264・すぐ再生を始められる構造）に変換して登録する。
//
// 使い方（ffmpeg と ffprobe が必要）:
//   node scripts/optimize-videos.js                      対象の一覧を出すだけ（何も変更しない）
//   node scripts/optimize-videos.js --apply              変換して保存し、再生用として登録する
//   node scripts/optimize-videos.js --apply --limit 3    3本だけ処理する
//   node scripts/optimize-videos.js --env .env.production-tools   読み込む環境変数ファイルを変える
//
// 安全のための決まり:
// - 元の動画は消さない・上書きしない。変換したものを別の名前で保存し、VideoAsset.playUrl に登録する
// - 元に戻すときは、VideoAsset の playUrl を NULL にすればよい（元の動画がそのまま再生される）
// - ローカル以外のデータベースに対して --apply するときは、--confirm-host=<データベースのホスト名> が必要
//   （接続先を取り違えたまま実行しないため。本番への実行は人が行う）
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { DeleteObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import { isLocalDatabaseUrl } from './lib/assert-local-database.js'
import { needsOptimizing, hasIndexAtStart, targetSize, targetBitrate, parseFrameRate } from './lib/video-rules.js'

const run = promisify(execFile)

function parseArgs(argv) {
  const args = { apply: false, limit: Infinity, env: '.env.local', confirmHost: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--apply') args.apply = true
    else if (arg === '--limit') args.limit = Number(argv[++i])
    else if (arg === '--env') args.env = argv[++i]
    else if (arg.startsWith('--confirm-host=')) args.confirmHost = arg.slice('--confirm-host='.length)
    else throw new Error(`知らない引数です: ${arg}`)
  }
  if (!(args.limit > 0)) throw new Error('--limit には 1 以上の数を指定してください')
  return args
}

const args = parseArgs(process.argv.slice(2))
dotenv.config({ path: args.env, quiet: true })

const databaseHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? '').hostname
  } catch {
    return ''
  }
})()
const publicBase = (process.env.NEXT_PUBLIC_R2_PUBLIC_URL ?? '').replace(/\/$/, '')
if (!databaseHost || !publicBase) throw new Error(`${args.env} に DATABASE_URL と NEXT_PUBLIC_R2_PUBLIC_URL が必要です`)

console.log(`データベース: ${databaseHost}`)
console.log(`動画の保存先: ${publicBase}`)
console.log(args.apply ? 'モード: 変換して登録する（--apply）' : 'モード: 一覧を出すだけ（何も変更しません。実行するには --apply）')

// データベースだけでなく、動画の保存先もローカル（保存先の代役）であることを確かめる。
// 「データベースは手元、保存先は本番」の組み合わせで、確認なしに本番のバケットへ書き込まないため
const storageIsLocal = (() => {
  try {
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(process.env.R2_ENDPOINT ?? '').hostname)
  } catch {
    return false
  }
})()
if (args.apply && (!isLocalDatabaseUrl(process.env.DATABASE_URL) || !storageIsLocal) && args.confirmHost !== databaseHost) {
  throw new Error(
    `データベースか動画の保存先が、ローカルではありません。実行するには --confirm-host=${databaseHost} を付けてください（先にバックアップを取ること）`
  )
}

const prisma = new PrismaClient()
const endpointOverride = process.env.R2_ENDPOINT
const s3 = new S3Client({
  region: 'auto',
  endpoint: endpointOverride || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  forcePathStyle: Boolean(endpointOverride),
  // アプリ側（src/lib/r2.ts）と同じ設定。ファイルを、大きさを明示したそのままの形で送る
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '', secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '' },
})
const bucket = process.env.R2_BUCKET_NAME

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)}MB`

/** 動画の情報を読む（ファイルでも URL でもよい） */
async function probe(source) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', source], { maxBuffer: 16 * 1024 * 1024 })
  const info = JSON.parse(stdout)
  const video = info.streams.find((s) => s.codec_type === 'video')
  if (!video) throw new Error('映像が入っていません')
  const rotation = Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0)
  const swapped = Math.abs(rotation) % 180 === 90
  const duration = Number(info.format.duration ?? video.duration ?? 0)
  const bytes = Number(info.format.size ?? 0)
  return {
    codec: video.codec_name,
    width: swapped ? video.height : video.width,
    height: swapped ? video.width : video.height,
    rotation,
    frameRate: parseFrameRate(video.avg_frame_rate),
    duration,
    bytes,
    bitrate: Number(video.bit_rate ?? 0) || (duration > 0 ? (bytes * 8) / duration : 0),
    hasAudio: info.streams.some((s) => s.codec_type === 'audio'),
  }
}

/** ファイルの先頭を読んで、再生に必要な目次（moov）が先頭側にあるかを調べる */
async function indexAtStart(url) {
  const response = await fetch(url, { headers: { Range: 'bytes=0-1048575' } })
  if (!response.ok) throw new Error(`取得できませんでした（${response.status}）`)
  return hasIndexAtStart(new Uint8Array(await response.arrayBuffer()))
}

async function download(url, file) {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`ダウンロードできませんでした（${response.status}）`)
  await pipeline(response.body, fs.createWriteStream(file))
}

async function upload(key, file, contentType) {
  const size = fs.statSync(file).size
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: fs.createReadStream(file), ContentLength: size, ContentType: contentType, CacheControl: 'public, max-age=31536000, immutable' }))
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
  if (Number(head.ContentLength) !== size) throw new Error(`保存した大きさが合いません: ${key}`)
  return size
}

async function convert(input, output, poster, source) {
  const size = targetSize(source.width, source.height)
  const bitrate = targetBitrate(source.duration)
  const videoArgs = ['-c:v', 'libx264', '-preset', 'medium', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-b:v', String(bitrate), '-maxrate', String(Math.round(bitrate * 1.3)), '-bufsize', String(bitrate * 2), '-vf', `scale=${size.width}:${size.height}`, '-force_key_frames', 'expr:gte(t,n_forced*2)']
  if (source.frameRate > 31) videoArgs.push('-r', '30')
  const audioArgs = source.hasAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'] : ['-an']
  await run('ffmpeg', ['-y', '-v', 'error', '-i', input, ...videoArgs, ...audioArgs, '-movflags', '+faststart', output], { maxBuffer: 16 * 1024 * 1024 })
  const at = Math.min(1, Math.max(0, source.duration / 2))
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(at), '-i', output, '-frames:v', '1', '-q:v', '4', poster])
}

async function main() {
  const posts = await prisma.post.findMany({ select: { videoUrls: true } })
  const urls = [...new Set(posts.flatMap((p) => p.videoUrls))].filter((url) => url.startsWith(`${publicBase}/`))
  const assets = new Map((await prisma.videoAsset.findMany({ where: { url: { in: urls } } })).map((a) => [a.url, a]))
  console.log(`\n活動報告に付いている動画: ${urls.length}本`)

  const targets = []
  for (const url of urls) {
    const name = url.slice(publicBase.length + 1)
    if (assets.get(url)?.playUrl) {
      console.log(`- ${name}: 変換済み（スキップ）`)
      continue
    }
    try {
      const source = await probe(url)
      const reasons = needsOptimizing(source, await indexAtStart(url))
      const summary = `${source.width}x${source.height} ${source.codec} ${(source.bitrate / 1e6).toFixed(1)}Mbps ${Math.round(source.duration)}秒 ${mb(source.bytes)}`
      if (reasons.length === 0) {
        console.log(`- ${name}: ${summary} → そのままで再生しやすい（スキップ）`)
        continue
      }
      const estimate = (targetBitrate(source.duration) + 128_000) * source.duration / 8
      console.log(`- ${name}: ${summary} → 変換する（${reasons.join('・')}）。変換後の見込み ${mb(estimate)}`)
      targets.push({ url, name, source })
    } catch (err) {
      console.log(`- ${name}: 調べられませんでした（${err.message}）`)
    }
  }

  console.log(`\n変換の対象: ${targets.length}本`)
  if (!args.apply || targets.length === 0) return

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'optimize-videos-'))
  let done = 0
  try {
    for (const target of targets.slice(0, args.limit)) {
      const input = path.join(work, 'input')
      const output = path.join(work, 'output.mp4')
      const poster = path.join(work, 'poster.jpg')
      // この回で新しく保存したファイル。登録まで終わらなかったら消す（元の動画には触らない）
      const created = []
      let registered = false
      try {
        console.log(`\n[${done + 1}/${Math.min(targets.length, args.limit)}] ${target.name}`)
        console.log('  ダウンロード中…')
        await download(target.url, input)
        console.log('  変換中…')
        await convert(input, output, poster, target.source)
        const result = await probe(output)
        const key = `videos/${Date.now()}-${randomBytes(6).toString('hex')}.mp4`
        const posterKey = key.replace(/\.mp4$/, '-poster.jpg')
        console.log(`  保存中…（${mb(target.source.bytes)} → ${mb(result.bytes)}）`)
        created.push(key, posterKey)
        const bytes = await upload(key, output, 'video/mp4')
        await upload(posterKey, poster, 'image/jpeg')
        const data = { playUrl: `${publicBase}/${key}`, posterUrl: `${publicBase}/${posterKey}`, width: result.width, height: result.height, duration: result.duration, bytes: BigInt(bytes) }
        await prisma.videoAsset.upsert({ where: { url: target.url }, update: data, create: { url: target.url, ...data } })
        registered = true
        console.log(`  登録しました: ${data.playUrl}`)
        done++
      } catch (err) {
        console.log(`  失敗しました（この動画は元のまま再生されます）: ${err.message}`)
      } finally {
        if (!registered) {
          for (const createdKey of created) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: createdKey })).catch(() => {})
        }
        for (const file of [input, output, poster]) fs.rmSync(file, { force: true })
      }
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  console.log(`\n完了: ${done}本を変換しました。残り ${targets.length - done}本`)
}

main()
  .catch((err) => {
    console.error(err.message)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
