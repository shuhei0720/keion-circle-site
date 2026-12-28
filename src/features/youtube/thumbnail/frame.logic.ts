// 動画のコマから、サムネに使う写真を選ぶ計算（純粋関数）。ブラウザとサーバーの両方から使う。
import { PHOTO_RATIO } from './thumbnail.types'
import type { Crop, FramePixels } from './thumbnail.types'

/** 縮めたコマの幅。点は、この大きさで付ける（大きさが違うと、点も変わる） */
export const SCORE_WIDTH = 320

/** これより細かい所が少なければ、ピンぼけとみなす。ピントの合った動画は 30〜180、全編ピンぼけの動画は 12 だった */
const BLURRED_BELOW = 25
/** 切り抜いたあとの、最低の幅（px）。これより小さくすると、引き伸ばした写真がぼける */
const MIN_CROP_WIDTH = 1280
const ZOOMS = [1, 0.9, 0.8, 0.7]
/** 切り抜きの候補を残す数 */
export const MAX_PHOTOS = 6

/** 明るさ。1点につき1つ */
function lightOf({ data, width, height }: FramePixels): Float32Array {
  const light = new Float32Array(width * height)
  for (let i = 0; i < light.length; i += 1) light[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
  return light
}

/** まわりとの明るさの違い。ピントの合った所・物のある所ほど大きい */
function detailOf(light: Float32Array, width: number, height: number): Float32Array {
  const detail = new Float32Array(width * height)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x
      detail[i] = Math.abs(4 * light[i] - light[i - 1] - light[i + 1] - light[i - width] - light[i + width])
    }
  }
  return detail
}

/** 左上からの合計の表。四角の中の合計が、4回の足し引きで出る */
function sumTable(values: Float32Array, width: number, height: number): (left: number, top: number, right: number, bottom: number) => number {
  const table = new Float64Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y += 1) {
    let row = 0
    for (let x = 0; x < width; x += 1) {
      row += values[y * width + x]
      table[(y + 1) * (width + 1) + x + 1] = table[y * (width + 1) + x + 1] + row
    }
  }
  const at = (x: number, y: number) => table[y * (width + 1) + x]
  return (left, top, right, bottom) => at(right, bottom) - at(left, bottom) - at(right, top) + at(left, top)
}

const mean = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * コマの良さ。はっきり写っていて、画面いっぱいに（とくに真ん中に）人や楽器があり、明るいものほど高い
 * @returns sharp: いちばん細かい所の細かさ（ピンぼけかどうかに使う）
 */
export function scoreFrame(frame: FramePixels): { sharp: number; score: number } {
  const { data, width, height } = frame
  const light = lightOf(frame)
  const detail = detailOf(light, width, height)
  const finest = detail.slice().sort().slice(-Math.max(1, Math.floor(detail.length * 0.05)))
  const sharp = mean(finest)

  // 画面を 12×8 のマスに分け、物の写っているマスを数える
  const sum = sumTable(detail, width, height)
  const [columns, rows] = [12, 8]
  let filled = 0
  let filledCenter = 0
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      const [left, right] = [Math.floor((c * width) / columns), Math.floor(((c + 1) * width) / columns)]
      const [top, bottom] = [Math.floor((r * height) / rows), Math.floor(((r + 1) * height) / rows)]
      if (sum(left, top, right, bottom) / ((right - left) * (bottom - top)) <= 6) continue
      filled += 1
      if (c >= 3 && c < 9 && r >= 2 && r < 7) filledCenter += 1
    }
  }

  const average = mean(light)
  const contrast = Math.sqrt(light.reduce((total, value) => total + (value - average) ** 2, 0) / light.length)
  let color = 0
  for (let i = 0; i < data.length; i += 4) color += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
  color /= light.length

  const score =
    Math.min(sharp, 90) / 90 +
    (filled / (columns * rows)) * 0.9 +
    (filledCenter / 30) * 0.7 +
    (1 - Math.min(1, Math.abs(average - 120) / 120)) * 0.4 +
    (Math.min(contrast, 70) / 70) * 0.4 +
    (Math.min(color, 60) / 60) * 0.2
  return { sharp, score }
}

/**
 * コマのどこを使うか。天井や床だけの所を外し、人や楽器の集まっている所を取る。
 * @param sourceWidth 縮める前の幅（px）。小さい動画は、拡大するとぼけるので、拡大しない
 * @returns 全体を 1 とした位置と大きさ
 */
export function chooseCrop(frame: FramePixels, sourceWidth: number): Crop {
  const { width, height } = frame
  const detail = detailOf(lightOf(frame), width, height)
  // 近くの点とならして、人や楽器のかたまりとして見る
  const near = Math.round(width * 0.056)
  const rough = sumTable(detail, width, height)
  const crowded = new Float32Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [left, top, right, bottom] = [Math.max(0, x - near), Math.max(0, y - near), Math.min(width, x + near + 1), Math.min(height, y + near + 1)]
      crowded[y * width + x] = Math.min(1, rough(left, top, right, bottom) / ((right - left) * (bottom - top)) / 14)
    }
  }
  const sum = sumTable(crowded, width, height)

  // 横長すぎる動画は、高さに合わせる
  const widest = Math.min(1, (height * PHOTO_RATIO) / width)
  const zooms = ZOOMS.filter((zoom) => zoom === 1 || sourceWidth * widest * zoom >= MIN_CROP_WIDTH)
  let best: Crop & { value: number } = { x: 0, y: 0, width: widest, height: 1, value: -1 }
  for (const zoom of zooms) {
    const w = Math.round(width * widest * zoom)
    const h = Math.min(height, Math.round(w / PHOTO_RATIO))
    for (let y = 0; y <= height - h; y += 4) {
      for (let x = 0; x <= width - w; x += 6) {
        // 大きく取るほうと、上のほうを、少し優先する。狭く切りすぎると何をしているか分からず、下に寄せすぎると頭が切れる
        const value = sum(x, y, x + w, y + h) / (w * h) + 0.28 * zoom - 0.15 * (y / height)
        if (value > best.value) best = { x: x / width, y: y / height, width: w / width, height: h / height, value }
      }
    }
  }
  const { x, y, width: cropWidth, height: cropHeight } = best
  return { x, y, width: cropWidth, height: cropHeight }
}

/**
 * 時刻の順に並んだコマから、候補を選ぶ。似たコマばかりにならないように、時間で分けて1枚ずつ取り、良い順に並べる
 * @returns blurred: ずっとピンぼけの動画か
 */
export function pickFrames<T extends { sharp: number; score: number }>(frames: T[]): { photos: T[]; blurred: boolean } {
  const size = Math.max(1, Math.ceil(frames.length / MAX_PHOTOS))
  const parts = Array.from({ length: Math.ceil(frames.length / size) }, (_, i) => frames.slice(i * size, (i + 1) * size))
  const photos = parts.map((part) => part.reduce((best, frame) => (frame.score > best.score ? frame : best))).sort((a, b) => b.score - a.score)
  return { photos, blurred: photos.length > 0 && photos.every(({ sharp }) => sharp < BLURRED_BELOW) }
}
