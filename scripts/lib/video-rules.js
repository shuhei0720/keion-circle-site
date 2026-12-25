// 動画を変換するかどうかの決まり。ブラウザ側の決まり（src/features/media/upload/video-plan.ts）と同じ値にそろえる。

const TARGET_SHORT_SIDE = 720
const MAX_FRAME_RATE = 30
const MAX_PASS_THROUGH_BITRATE = 3_500_000
const BITRATE_NORMAL = 2_500_000
const BITRATE_LONG = 1_800_000
const LONG_VIDEO_SECONDS = 20 * 60

const even = (value) => Math.max(2, Math.round(value / 2) * 2)

/**
 * 変換後の大きさ。短い辺を 720px に合わせる（もともと小さい動画は大きくしない）。
 * @param {number} width
 * @param {number} height
 * @returns {{ width: number, height: number }}
 */
export function targetSize(width, height) {
  const short = Math.min(width, height)
  if (short <= TARGET_SHORT_SIDE) return { width: even(width), height: even(height) }
  const scale = TARGET_SHORT_SIDE / short
  return { width: even(width * scale), height: even(height * scale) }
}

/**
 * 変換後の映像のビットレート。長い動画は、保存先の容量を抑えるために下げる（1時間で 1GB 未満）。
 * @param {number} durationSeconds
 */
export function targetBitrate(durationSeconds) {
  return durationSeconds >= LONG_VIDEO_SECONDS ? BITRATE_LONG : BITRATE_NORMAL
}

/**
 * ffprobe の "30000/1001" のような表記を、1秒あたりのコマ数にする。
 * @param {string | undefined} value
 */
export function parseFrameRate(value) {
  if (!value) return 0
  const [a, b] = String(value).split('/').map(Number)
  if (!Number.isFinite(a) || a <= 0) return 0
  if (b === undefined) return a
  return Number.isFinite(b) && b > 0 ? a / b : 0
}

/**
 * 変換が必要な理由を返す。空なら、そのままで再生しやすい。
 * @param {{ codec: string, width: number, height: number, rotation: number, frameRate: number, bitrate: number }} source
 * @param {boolean} indexAtStart 再生に必要な目次（moov）がファイルの先頭側にあるか
 * @returns {string[]}
 */
export function needsOptimizing(source, indexAtStart) {
  const reasons = []
  if (source.codec !== 'h264') reasons.push(`形式が ${source.codec}`)
  if (Math.min(source.width, source.height) > TARGET_SHORT_SIDE) reasons.push('画面が大きい')
  if (source.bitrate > MAX_PASS_THROUGH_BITRATE) reasons.push('データ量が多い')
  if (source.frameRate > MAX_FRAME_RATE + 1) reasons.push('コマ数が多い')
  if (!indexAtStart) reasons.push('再生開始に必要な情報が末尾にある')
  return reasons
}

/**
 * MP4 の先頭部分を読んで、目次（moov）が映像データ（mdat）より前にあるかを返す。
 * 渡された範囲に moov も mdat も見つからなければ false（末尾にあるとみなす）。
 * @param {Uint8Array} head ファイルの先頭の数百KB〜1MB
 */
export function hasIndexAtStart(head) {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
  let offset = 0
  while (offset + 8 <= head.byteLength) {
    let size = view.getUint32(offset)
    const type = String.fromCharCode(head[offset + 4], head[offset + 5], head[offset + 6], head[offset + 7])
    if (type === 'moov') return true
    if (type === 'mdat') return false
    if (size === 1) {
      if (offset + 16 > head.byteLength) return false
      size = Number(view.getBigUint64(offset + 8))
    }
    // 大きさが 0（ファイルの終わりまで）や壊れた値なら、それ以上たどれない
    if (size < 8) return false
    offset += size
  }
  return false
}
