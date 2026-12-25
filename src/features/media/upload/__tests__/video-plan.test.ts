import { BITRATE_LONG, BITRATE_NORMAL, losesAudio, overallRatio, planVideo, targetSize, type SourceVideo } from '../video-plan'

const source = (over: Partial<SourceVideo> = {}): SourceVideo => ({
  codec: 'avc',
  width: 1280,
  height: 720,
  rotation: 0,
  duration: 120,
  bitrate: 2_000_000,
  frameRate: 30,
  ...over,
})

describe('targetSize', () => {
  it('1080p の横長は 1280x720 にする', () => {
    expect(targetSize(1920, 1080)).toEqual({ width: 1280, height: 720 })
  })

  it('縦長（スマホの縦撮り）は短辺の幅を 720 にする', () => {
    expect(targetSize(1080, 1920)).toEqual({ width: 720, height: 1280 })
  })

  it('4K も 720p にする', () => {
    expect(targetSize(3840, 2160)).toEqual({ width: 1280, height: 720 })
  })

  it('720p 以下は拡大しない', () => {
    expect(targetSize(1280, 720)).toEqual({ width: 1280, height: 720 })
    expect(targetSize(640, 360)).toEqual({ width: 640, height: 360 })
  })

  it('幅・高さは必ず偶数（奇数だと変換できない端末がある）', () => {
    const size = targetSize(1919, 1081)
    expect(size.width % 2).toBe(0)
    expect(size.height % 2).toBe(0)
    expect(targetSize(641, 361)).toEqual({ width: 642, height: 362 })
  })
})

describe('planVideo', () => {
  it('すでに軽い H.264（720p・2Mbps・30コマ）は作り直さない', () => {
    expect(planVideo(source()).reencode).toBe(false)
  })

  it.each([
    ['1080p', { width: 1920, height: 1080 }],
    ['H.265（iPhone の標準）', { codec: 'hevc' }],
    ['方式が分からない', { codec: null }],
    ['ビットレートが高い', { bitrate: 8_000_000 }],
    ['60コマ', { frameRate: 60 }],
    ['回転の指定つき', { rotation: 90 }],
  ])('%s は作り直す', (_name, over) => {
    expect(planVideo(source(over)).reencode).toBe(true)
  })

  it('29.97 / 30 コマはそのまま、60 コマは 30 に落とす', () => {
    expect(planVideo(source({ frameRate: 29.97 })).frameRate).toBeNull()
    expect(planVideo(source({ frameRate: 30 })).frameRate).toBeNull()
    expect(planVideo(source({ frameRate: 59.94 })).frameRate).toBe(30)
  })

  it('20分以上の動画は、容量を抑えるためビットレートを下げる', () => {
    expect(planVideo(source({ duration: 19 * 60 })).bitrate).toBe(BITRATE_NORMAL)
    expect(planVideo(source({ duration: 20 * 60 })).bitrate).toBe(BITRATE_LONG)
    expect(planVideo(source({ duration: 3600 })).bitrate).toBe(BITRATE_LONG)
  })

  it('1時間の動画が 1GB を下回る設定になっている', () => {
    const plan = planVideo(source({ duration: 3600, width: 1920, height: 1080 }))
    const videoBytes = (plan.bitrate * 3600) / 8
    const audioBytes = (192_000 * 3600) / 8
    expect(videoBytes + audioBytes).toBeLessThan(1024 ** 3)
  })
})

describe('overallRatio', () => {
  it('変換中は、変換の進みを超えない', () => {
    expect(overallRatio(0.4, 100, 100, false)).toBeCloseTo(0.4)
    expect(overallRatio(0.4, 0, 100, false)).toBeCloseTo(0.2)
  })

  it('変換が終わったら、送信の進みそのもの', () => {
    expect(overallRatio(1, 50, 100, true)).toBe(0.5)
    expect(overallRatio(1, 100, 100, true)).toBe(1)
  })

  it('おかしな値でも 0〜1 に収まる', () => {
    expect(overallRatio(NaN, 0, 0, false)).toBe(0)
    expect(overallRatio(2, 300, 100, true)).toBe(1)
  })
})

describe('losesAudio（変換で音が無くなるか）', () => {
  const [video, audio] = [{ type: 'video' }, { type: 'audio' }]
  it('音声が外れて、ほかに残らないなら true', () => expect(losesAudio([video], [audio])).toBe(true))
  it('iPhone の空間オーディオのように、2本目の音声だけが外れるなら false', () => expect(losesAudio([video, audio], [audio])).toBe(false))
  it('もともと音声が無い、または音声以外（小さな見本の画像など）だけが外れるなら false', () => {
    expect(losesAudio([video], [])).toBe(false)
    expect(losesAudio([video], [video])).toBe(false)
  })
})
