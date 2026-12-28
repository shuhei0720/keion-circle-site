// サムネの画像を作る（サーバー専用）。
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import sharp from 'sharp'
import { MAX_PHOTOS, SCORE_WIDTH, chooseCrop, pickFrames, scoreFrame } from './frame.logic'
import { mainStyle, withoutEmoji } from './thumbnail.logic'
import { THUMBNAIL, type ThumbnailText } from './thumbnail.types'

const { width, height, photoHeight } = THUMBNAIL
const BAND_HEIGHT = height - photoHeight
/** 文字を入れる幅。右下には、YouTube が動画の長さを重ねる */
const TEXT_WIDTH = 1560
/** サイトの標準の配色の紫（colors.css の --accent）。画像の中では、画面の変数を使えない */
const BAND_COLOR = '#6d3fc4'
/** 字体に無い字（ハングルなど）と絵文字は、next/og が外のサーバーへ取りに行く。それを待つ長さ */
const GLYPHS_MS = 5000
/** これより大きい画像は読まない（開くだけでメモリを使い切るため） */
const MAX_PIXELS = 5000 * 5000

const open = (bytes: Uint8Array) => sharp(bytes, { limitInputPixels: MAX_PIXELS })

/** 写真として開けるか。途中で切れたものも断る */
export const isReadable = (bytes: Uint8Array): Promise<boolean> =>
  open(bytes)
    // 幅だけを決めると、とても細長い画像が縦に大きくのび、メモリを使い切る
    .resize(SCORE_WIDTH, SCORE_WIDTH, { fit: 'inside' })
    .raw()
    .toBuffer()
    .then(
      () => true,
      () => false
    )

/** サイトの題名と同じ字体の、全部の字が入ったもの */
const loadFont = () => readFile(join(process.cwd(), 'src/app/fonts/DelaGothicOne-Regular.ttf'))
let font: ReturnType<typeof loadFont> | null = null

async function renderBand({ main, sub }: ThumbnailText): Promise<Buffer> {
  font ??= loadFont()
  const { size, lines } = mainStyle(main, TEXT_WIDTH)
  const image = new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: '100%', height: '100%', padding: '0 72px', background: BAND_COLOR, color: '#fff' }}>
        <div style={{ fontSize: lines === 1 ? 54 : 42, lineHeight: 1.2, whiteSpace: 'nowrap' }}>{sub}</div>
        <div style={{ display: 'block', width: TEXT_WIDTH, fontSize: size, lineHeight: lines === 1 ? 1.15 : 1.1, lineClamp: lines, wordBreak: 'break-word' }}>{main}</div>
      </div>
    ),
    { width, height: BAND_HEIGHT, fonts: [{ name: 'Dela Gothic One', data: await font, weight: 400, style: 'normal' }] }
  )
  return Buffer.from(await image.arrayBuffer())
}

async function renderInTime(text: ThumbnailText): Promise<Buffer> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('字を取りに行った先から、返事がありません')), GLYPHS_MS)
  })
  return Promise.race([renderBand(text), late]).finally(() => clearTimeout(timer))
}

/** 題名の帯。絵文字の絵が取れないときは、絵文字を外して作る */
async function drawBand(text: ThumbnailText): Promise<Buffer> {
  const plain = { main: withoutEmoji(text.main), sub: withoutEmoji(text.sub) }
  if (plain.main === text.main && plain.sub === text.sub) return renderInTime(text)
  return renderInTime(text).catch(() => renderInTime(plain))
}

/** 上に写真、下に題名の帯を置いた JPEG */
export async function drawThumbnail(photo: Uint8Array, text: ThumbnailText): Promise<Uint8Array<ArrayBuffer>> {
  const [top, band] = await Promise.all([
    // 一覧では小さく出るので、少し明るく、はっきりさせる
    open(photo).resize(width, photoHeight, { fit: 'cover' }).modulate({ brightness: 1.08, saturation: 1.12 }).linear(1.06, -8).toBuffer(),
    drawBand(text),
  ])
  const canvas = sharp({ create: { width, height, channels: 3, background: BAND_COLOR } })
  const jpeg = await canvas.composite([{ input: top, left: 0, top: 0 }, { input: band, left: 0, top: photoHeight }]).jpeg({ quality: 90 }).toBuffer()
  return new Uint8Array(jpeg)
}

/** YouTube の小さいコマは 4:3 で、横長の動画だと、上と下に黒い帯が付いている。帯を切り落とす */
async function trimBars(bytes: Uint8Array): Promise<Uint8Array> {
  const { width, height } = await open(bytes).metadata()
  if (width * 3 !== height * 4) return bytes
  const inner = Math.round((width * 9) / 16)
  return open(bytes).extract({ left: 0, top: Math.round((height - inner) / 2), width, height: inner }).jpeg({ quality: 95 }).toBuffer()
}

/** 動画のコマから、サムネ用の写真を作る。ブラウザで動画から取れなかったときに使う（ブラウザの側は take-photos.ts） */
export async function photosFromStills(stills: Uint8Array[]): Promise<{ photos: Uint8Array[]; blurred: boolean }> {
  const frames = await Promise.all(
    stills.map(async (still) => {
      const bytes = await trimBars(still)
      const { data, info } = await open(bytes).resize(SCORE_WIDTH).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const pixels = { data, width: info.width, height: info.height }
      return { bytes, pixels, ...scoreFrame(pixels) }
    })
  )
  const { photos, blurred } = pickFrames(frames)
  const cut = async ({ bytes, pixels }: (typeof frames)[number]) => {
    const { width: fullWidth, height: fullHeight } = await open(bytes).metadata()
    const crop = chooseCrop(pixels, fullWidth)
    const [left, top] = [Math.floor(crop.x * fullWidth), Math.floor(crop.y * fullHeight)]
    const area = { left, top, width: Math.min(fullWidth - left, Math.round(crop.width * fullWidth)), height: Math.min(fullHeight - top, Math.round(crop.height * fullHeight)) }
    return open(bytes).extract(area).jpeg({ quality: 90 }).toBuffer()
  }
  return { photos: await Promise.all(photos.slice(0, MAX_PHOTOS).map(cut)), blurred }
}
