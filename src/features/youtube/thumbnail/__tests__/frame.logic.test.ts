import { MAX_PHOTOS, SCORE_WIDTH, chooseCrop, pickFrames, scoreFrame } from '../frame.logic'
import type { FramePixels } from '../thumbnail.types'

/** 点ごとの明るさから、灰色のコマを作る */
function frame(light: (x: number, y: number) => number, width = SCORE_WIDTH, height = 180): FramePixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set([light(x, y), light(x, y), light(x, y), 255], (y * width + x) * 4)
  return { data, width, height }
}
/** 細かい市松模様（人や楽器の写った所のかわり） */
const busy = (x: number, y: number) => ((x >> 1) + (y >> 1)) % 2 === 0 ? 70 : 170

describe('scoreFrame', () => {
  it('はっきりしたコマは、ぼけたコマ・真っ暗なコマより点が高い', () => {
    const clear = scoreFrame(frame(busy))
    const blurred = scoreFrame(frame((x) => 70 + (x / SCORE_WIDTH) * 100))
    const black = scoreFrame(frame(() => 0))
    expect(clear.score).toBeGreaterThan(blurred.score)
    expect(blurred.score).toBeGreaterThan(black.score)
    expect(clear.sharp).toBeGreaterThan(100)
    expect(blurred.sharp).toBeLessThan(5)
    expect(black.sharp).toBe(0)
  })

  it('同じ細かさなら、端だけより、真ん中に写っているほうが点が高い', () => {
    const inBox = (left: number, x: number, y: number) => x >= left && x < left + 120 && y >= 50 && y < 140
    const center = scoreFrame(frame((x, y) => (inBox(100, x, y) ? busy(x, y) : 120)))
    const edge = scoreFrame(frame((x, y) => (inBox(0, x, y) ? busy(x, y) : 120)))
    expect(center.score).toBeGreaterThan(edge.score)
  })
})

describe('chooseCrop', () => {
  // 右下の4分の1だけに物がある
  const corner = frame((x, y) => (x >= 160 && y >= 90 ? busy(x, y) : 120))
  const RATIO = 64 / 27

  it('物の集まった側に寄せる。形は、いつも 64:27', () => {
    const crop = chooseCrop(corner, 1920)
    expect(crop.x).toBeGreaterThan(0.2)
    expect(crop.y).toBeGreaterThan(0.3)
    expect((crop.width * 1920) / (crop.height * 1080)).toBeCloseTo(RATIO, 1)
  })

  it('切っても幅が1280px残るときだけ、0.7倍まで切る。残らなければ、切らずに使う', () => {
    expect(chooseCrop(corner, 1829).width).toBeCloseTo(0.7, 2)
    expect(chooseCrop(corner, 1828).width).toBeCloseTo(0.8, 2)
    expect(chooseCrop(corner, 1280).width).toBe(1)
  })

  it('全体に写っていれば、切らずに、少し上に寄せる', () => {
    expect(chooseCrop(frame(busy), 1920)).toMatchObject({ x: 0, y: 0, width: 1 })
  })

  it.each([
    ['縦の動画', 320, 569],
    ['とても横長の動画', 320, 100],
    ['とても小さい動画', 320, 8],
  ])('%sでも、はみ出さない', (_name, width, height) => {
    const { x, y, ...size } = chooseCrop(frame(busy, width, height), 1080)
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0)
    expect(x + size.width).toBeLessThanOrEqual(1)
    expect(y + size.height).toBeLessThanOrEqual(1)
    expect(size.width * size.height).toBeGreaterThan(0)
  })
})

describe('pickFrames', () => {
  const frames = (count: number, sharp = 80) => Array.from({ length: count }, (_, at) => ({ at, sharp, score: (at * 7) % 11 }))

  it('時間で6つに分けて1枚ずつ取り、点の高い順に並べる', () => {
    const { photos, blurred } = pickFrames(frames(24))
    expect(photos).toHaveLength(MAX_PHOTOS)
    expect(photos.map(({ at }) => Math.floor(at / 4)).sort()).toEqual([0, 1, 2, 3, 4, 5])
    expect(photos.map(({ score }) => score)).toEqual(photos.map(({ score }) => score).sort((a, b) => b - a))
    expect(blurred).toBe(false)
  })

  it('コマが少なければ、全部を候補にする。無ければ空', () => {
    expect(pickFrames(frames(3)).photos).toHaveLength(3)
    expect(pickFrames(frames(7)).photos).toHaveLength(4)
    expect(pickFrames([])).toEqual({ photos: [], blurred: false })
  })

  it('全部の細かさが25未満なら「ずっとピンぼけ」。1枚でも25あれば違う', () => {
    expect(pickFrames(frames(6, 24.9)).blurred).toBe(true)
    expect(pickFrames([...frames(5, 24.9), { at: 5, sharp: 25, score: 0 }]).blurred).toBe(false)
  })
})
