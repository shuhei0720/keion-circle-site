import { Blob as NodeBlob } from 'node:buffer'
import { UploadError } from '@/features/media/upload/upload-api'
import { takePhotos, takePhotosFromOriginal } from '../take-photos'

// 動画と canvas は、本物のブラウザにしか無い（本物は E2E で通す）。ここでは、読み込みが途切れたときの進め方を確かめる
const SOURCE = 'https://media.example.com/a.mp4'
const DURATION = 240
const PIXELS = 320 * 180 * 4

/** 24コマのうち、読めないコマ（0から数える） */
let unreadable: (index: number) => boolean
let asked: number[]
/** 読めないコマで、失敗の知らせも来ない（回線が黙って止まる） */
let silent: boolean
/** 画面に置いてある動画。置いていない動画からは、絵を取り出せないブラウザがある */
let placed: Set<unknown>

class FakeVideo extends EventTarget {
  style = { cssText: '' }
  videoWidth = 1920
  videoHeight = 1080
  duration = DURATION
  readyState = 4
  /** iPhone の Safari と同じく、load() を呼ぶまで、コマの絵が届かない */
  loading = false
  set src(_url: string) {
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  }
  set currentTime(seconds: number) {
    const index = Math.floor((seconds / DURATION) * 24)
    asked.push(index)
    if (!this.loading || (silent && unreadable(index))) return
    queueMicrotask(() => this.dispatchEvent(new Event(unreadable(index) ? 'error' : 'seeked')))
  }
  setAttribute() {}
  removeAttribute() {}
  load() {
    this.loading = true
  }
  remove() {
    placed.delete(this)
  }
}

function fakeCanvas() {
  let drawn = 0
  return {
    width: 0,
    height: 0,
    // 白と黒が交互に並ぶ、はっきりした絵
    getContext: () => ({
      drawImage: (video: unknown) => (drawn = placed.has(video) ? 255 : 0),
      getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: Uint8ClampedArray.from({ length: PIXELS }, (_, i) => ((i >> 2) % 2) * drawn) }),
    }),
    // jsdom の Blob には、中身を読む arrayBuffer が無い
    toBlob: (done: (blob: NodeBlob) => void) => done(new NodeBlob(['jpeg'])),
  }
}

const createElement = document.createElement.bind(document)
const options = () => ({ signal: new AbortController().signal })

beforeEach(() => {
  asked = []
  silent = false
  unreadable = () => false
  placed = new Set()
  jest.spyOn(document.body, 'append').mockImplementation((video) => void placed.add(video))
  jest.spyOn(document, 'createElement').mockImplementation((tag: string) => (tag === 'video' ? new FakeVideo() : tag === 'canvas' ? fakeCanvas() : createElement(tag)) as unknown as HTMLElement)
})
afterEach(() => {
  jest.restoreAllMocks()
  // うまくいかなかったときも、動画を画面に残さない
  expect(placed.size).toBe(0)
})

describe('takePhotos', () => {
  it('24コマを見て、6枚を選ぶ', async () => {
    const taken = await takePhotos(SOURCE, options())
    expect(taken).toMatchObject({ blurred: false, complete: true })
    expect(taken!.photos).toHaveLength(6)
    expect(asked).toHaveLength(24)
  })

  it('続けて2コマまでの失敗なら、最後まで見る。3コマ続いたら、そこでやめる', async () => {
    unreadable = (index) => index % 3 !== 0
    expect(await takePhotos(SOURCE, options())).toMatchObject({ complete: true })
    expect(asked).toHaveLength(24)

    asked = []
    unreadable = (index) => index >= 2
    const taken = await takePhotos(SOURCE, options())
    expect(taken!.complete).toBe(false)
    expect(taken!.photos).toHaveLength(2)
    expect(asked).toEqual([0, 1, 2, 3, 4])
  })

  it('何の知らせも来なければ、1コマ15秒で次へ進む', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    try {
      silent = true
      unreadable = (index) => index >= 2
      const done = jest.fn()
      const taking = takePhotos(SOURCE, options()).then(done)
      await jest.advanceTimersByTimeAsync(44_999)
      expect(done).not.toHaveBeenCalled()
      await jest.advanceTimersByTimeAsync(1)
      jest.useRealTimers()
      await taking
      expect(done).toHaveBeenCalledWith(expect.objectContaining({ complete: false }))
      expect(asked).toEqual([0, 1, 2, 3, 4])
    } finally {
      jest.useRealTimers()
    }
  })

  it('1コマも読めなければ null。始める前に中止していたら、待たずに null', async () => {
    unreadable = () => true
    await expect(takePhotos(SOURCE, options())).resolves.toBeNull()
    asked = []
    await expect(takePhotos(SOURCE, { signal: AbortSignal.abort() })).resolves.toBeNull()
    expect(asked).toEqual([])
  })

  it('途中で中止したら、そこでやめる', async () => {
    const stop = new AbortController()
    await expect(takePhotos(SOURCE, { signal: stop.signal, onProgress: () => asked.length === 3 && stop.abort() })).rejects.toThrow()
    expect(asked.length).toBeLessThan(6)
  })
})

describe('takePhotosFromOriginal', () => {
  it('最後まで読めれば、1回目でも、その写真を使う', async () => {
    await expect(takePhotosFromOriginal(SOURCE, { ...options(), retried: false })).resolves.toMatchObject({ complete: true })
  })

  it.each([
    ['途中から', (index: number) => index >= 2, 'photos'],
    ['1コマも', () => true, null],
  ])('%s読めなければ、1回目は失敗にする。2回目は、取れた分で進める', async (_name, broken, second) => {
    unreadable = broken
    await expect(takePhotosFromOriginal(SOURCE, { ...options(), retried: false })).rejects.toThrow(new UploadError('元の動画を読み込めませんでした。やり直してください。次も読み込めなければ、YouTube の画像から作ります。'))
    const taken = await takePhotosFromOriginal(SOURCE, { ...options(), retried: true })
    expect(taken && 'photos').toBe(second)
  })

  it('コマを取り出す所で例外が出ても、行き止まりにしない', async () => {
    jest.mocked(document.createElement).mockImplementation((tag: string) => {
      if (tag === 'canvas') throw new Error('canvas の上限')
      return new FakeVideo() as unknown as HTMLElement
    })
    await expect(takePhotosFromOriginal(SOURCE, { ...options(), retried: false })).rejects.toThrow(UploadError)
    await expect(takePhotosFromOriginal(SOURCE, { ...options(), retried: true })).resolves.toBeNull()
  })

  it('中止したら、失敗とは区別する', async () => {
    const stopped = takePhotosFromOriginal(SOURCE, { signal: AbortSignal.abort(), retried: false })
    await expect(stopped).rejects.not.toBeInstanceOf(UploadError)
  })
})
