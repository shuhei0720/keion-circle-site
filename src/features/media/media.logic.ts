// 写真・動画まわりの純粋関数。

/** 秒を `3:05` / `1:02:03` の表記にする */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** バイト数を `12.3MB` / `1.2GB` の表記にする */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)}GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)}MB`
  return `${Math.max(1, Math.round(bytes / 1024))}KB`
}

/** 長辺が max を超えるときだけ、縦横比を保って縮める */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= max || longest === 0) return { width, height }
  const scale = max / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** 残り時間の目安（`約3分` / `1分未満`） */
export function formatRemaining(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  if (seconds < 60) return '1分未満'
  if (seconds < 3600) return `約${Math.ceil(seconds / 60)}分`
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.ceil((seconds % 3600) / 60)
  return minutes === 60 ? `約${hours + 1}時間` : `約${hours}時間${minutes}分`
}

/**
 * 選んだものが写真か動画か。端末が種類を付けないこと（HEIC など）があるので、名前の終わりも見る。
 * @param field 選んだ欄。種類も名前も手がかりにならないときは、欄のとおりに扱う
 */
export function fileKind({ name, type }: { name: string; type: string }, field: 'photo' | 'video'): 'photo' | 'video' {
  if (type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(name)) return 'photo'
  if (type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(name)) return 'video'
  return field
}

/** 動画の保存キーの形（サーバーが作ったものだけを受け付ける） */
const VIDEO_KEY_PATTERN = /^videos\/\d{13}-[a-z0-9]{8,16}\.(mp4|mov|m4v|webm)$/

/** 保存先にある動画の名前の形。以前のサイトが付けた名前（乱数が短い・拡張子が大文字のことがある）も含む */
const STORED_VIDEO_KEY_PATTERN = /^videos\/\d{13}-[a-z0-9]{1,16}\.(mp4|mov|m4v|webm)$/i

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm'] as const
type VideoExtension = (typeof VIDEO_EXTENSIONS)[number]

const VIDEO_CONTENT_TYPES: Record<VideoExtension, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

export function isVideoKey(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_KEY_PATTERN.test(value)
}

/** ファイル名から、受け付ける動画の拡張子を取り出す。対象外なら null */
export function videoExtensionOf(fileName: string): VideoExtension | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(fileName)?.[1].toLowerCase()
  return (VIDEO_EXTENSIONS as readonly string[]).includes(ext ?? '') ? (ext as VideoExtension) : null
}

export function videoContentType(ext: VideoExtension): string {
  return VIDEO_CONTENT_TYPES[ext]
}

/** 動画の保存キーを作る（時刻と乱数は外から渡す） */
export function buildVideoKey(now: Date, random: string, ext: VideoExtension): string {
  return `videos/${String(now.getTime()).padStart(13, '0')}-${random}.${ext}`
}

/** 動画のキーに対応する、静止画の保存キー */
export function posterKeyOf(videoKey: string): string {
  return videoKey.replace(/\.[a-z0-9]+$/i, '-poster.jpg')
}


/**
 * 動画を1本消すときに、保存先から消すファイルの一覧（動画本体と静止画）。
 * このサイト（以前のサイトを含む）が名前を付けたファイルだけを対象にし、それ以外には触らない。
 * @param keys 元の動画と、再生用に変換した動画の保存名（無ければ null）
 */
export function deletableVideoKeys(keys: (string | null | undefined)[]): string[] {
  const result = new Set<string>()
  for (const key of keys) {
    if (!key || !STORED_VIDEO_KEY_PATTERN.test(key)) continue
    result.add(key)
    result.add(posterKeyOf(key))
  }
  return [...result]
}

/**
 * 写真の保存名の形（サーバーが付けたものだけ）。
 * 報告に付ける写真の受け付けと、保存先からの削除は、この形のものに限る
 * （ほかの人のアイコンや、形の違うファイルを、報告の写真として登録して消す、といったことができないようにする）。
 */
const IMAGE_EXT = '(jpg|png|webp|gif)'
const POST_IMAGE_PATH = new RegExp(`^event-reports/\\d{13}-[a-f0-9]{12}\\.${IMAGE_EXT}$`)
const AVATAR_IMAGE_PATH = new RegExp(`^avatars/[A-Za-z0-9_-]+_\\d{13}\\.${IMAGE_EXT}$`)

/** 活動報告の写真の保存名か */
export function isPostImagePath(path: unknown): path is string {
  return typeof path === 'string' && POST_IMAGE_PATH.test(path)
}

/** アイコンの保存名か */
export function isAvatarImagePath(path: unknown): path is string {
  return typeof path === 'string' && AVATAR_IMAGE_PATH.test(path)
}

/** 1パートの大きさ（8MiB）と、送れるパート数の上限（8GiB ぶん） */
export const UPLOAD_PART_BYTES = 8 * 1024 * 1024
export const MAX_UPLOAD_PARTS = 1024

/**
 * 送信済みのパートが、完了してよい並びかを確かめる。
 * 1 から連番で、最後以外はすべて同じ大きさであること。問題があれば理由を返す。
 */
export function checkUploadedParts(parts: { partNumber: number; size: number }[]): string | null {
  if (parts.length === 0) return 'データが届いていません'
  if (parts.length > MAX_UPLOAD_PARTS) return '動画が大きすぎます'
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].partNumber !== i + 1) return `データの一部が届いていません（${i + 1} 番目）`
    if (i < parts.length - 1 && parts[i].size !== UPLOAD_PART_BYTES) return `データの大きさが正しくありません（${i + 1} 番目）`
  }
  if (parts.at(-1)!.size > UPLOAD_PART_BYTES || parts.at(-1)!.size <= 0) return 'データの大きさが正しくありません（末尾）'
  return null
}

/** これを超える動画（映像と音声の合計・bps）は、スマホの回線では再生が追いつかないことがある */
const HEAVY_TOTAL_BITRATE = 4_000_000

/**
 * 保存済みの動画を、軽くしたほうがよいか。
 * このサイトで変換してから送った動画は、必ず .mp4 で、大きさと長さが登録されている。
 * それ以外（以前のサイトで送った動画・変換できずにそのまま送った動画）は、軽くする対象にする。
 */
export function isHeavyVideo(video: { url: string; hasLightVersion: boolean; duration: number | null; bytes: number | null }): boolean {
  if (video.hasLightVersion) return false
  if (!video.url.toLowerCase().endsWith('.mp4') || !video.duration || !video.bytes) return true
  return (video.bytes * 8) / video.duration > HEAVY_TOTAL_BITRATE
}

/** JPEG のデータかどうか（先頭の印で判定する） */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

/** 画像の種類を、中身の先頭から判定する。対応していなければ null */
export function sniffImageType(bytes: Uint8Array): { contentType: string; ext: string } | null {
  if (isJpeg(bytes)) return { contentType: 'image/jpeg', ext: 'jpg' }
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { contentType: 'image/png', ext: 'png' }
  if (bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { contentType: 'image/webp', ext: 'webp' }
  }
  if (bytes.length > 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return { contentType: 'image/gif', ext: 'gif' }
  return null
}

/** 動画の付帯情報として受け取った数値を、妥当な範囲に丸める。おかしな値は null */
export function cleanVideoMeta(raw: { width?: unknown; height?: unknown; duration?: unknown }): { width: number | null; height: number | null; duration: number | null } {
  const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v) : null)
  const width = int(raw.width, 16384)
  const height = int(raw.height, 16384)
  const duration = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration > 0 && raw.duration <= 24 * 3600 ? Math.round(raw.duration * 10) / 10 : null
  return { width: width && height ? width : null, height: width && height ? height : null, duration }
}
