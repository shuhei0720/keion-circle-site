/**
 * @jest-environment node
 */
import { hasIndexAtStart, needsOptimizing, parseFrameRate, targetBitrate, targetSize } from '../video-rules.js'

const source = (over = {}) => ({ codec: 'h264', width: 1280, height: 720, rotation: 0, frameRate: 30, bitrate: 2_500_000, ...over })

/** MP4 の箱（大きさ4バイト + 名前4バイト + 中身）を作る */
function box(type, payloadBytes) {
  const bytes = new Uint8Array(8 + payloadBytes)
  new DataView(bytes.buffer).setUint32(0, bytes.length)
  bytes.set([...type].map((c) => c.charCodeAt(0)), 4)
  return bytes
}
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

describe('needsOptimizing', () => {
  it('720p・H.264・目次が先頭にある動画は、変換しない', () => {
    expect(needsOptimizing(source(), true)).toEqual([])
  })

  it.each([
    ['HEVC（iPhone の既定）', { codec: 'hevc' }, '形式が hevc'],
    ['1080p', { width: 1920, height: 1080 }, '画面が大きい'],
    ['縦向きの 1080p', { width: 1080, height: 1920 }, '画面が大きい'],
    ['17Mbps', { bitrate: 17_000_000 }, 'データ量が多い'],
    ['60コマ', { frameRate: 60 }, 'コマ数が多い'],
  ])('%s は変換する', (_name, over, reason) => {
    expect(needsOptimizing(source(over), true)).toContain(reason)
  })

  it('ちょうど 720p・3.5Mbps・30コマ（29.97 も）は変換しない', () => {
    expect(needsOptimizing(source({ bitrate: 3_500_000, frameRate: 30000 / 1001 }), true)).toEqual([])
    expect(needsOptimizing(source({ frameRate: 31 }), true)).toEqual([])
  })

  it('目次が末尾にあるだけでも、変換の対象にする（再生開始が遅くなるため）', () => {
    expect(needsOptimizing(source(), false)).toEqual(['再生開始に必要な情報が末尾にある'])
  })

  it('理由が重なれば、すべて返す', () => {
    expect(needsOptimizing(source({ codec: 'hevc', width: 3840, height: 2160, bitrate: 40_000_000, frameRate: 60 }), false)).toHaveLength(5)
  })
})

describe('targetSize', () => {
  it('短い辺を 720px に合わせる（横向き・縦向き）', () => {
    expect(targetSize(1920, 1080)).toEqual({ width: 1280, height: 720 })
    expect(targetSize(1080, 1920)).toEqual({ width: 720, height: 1280 })
    expect(targetSize(3840, 2160)).toEqual({ width: 1280, height: 720 })
  })

  it('もともと小さい動画は、大きくしない', () => {
    expect(targetSize(640, 360)).toEqual({ width: 640, height: 360 })
    expect(targetSize(1280, 720)).toEqual({ width: 1280, height: 720 })
  })

  it('幅と高さは偶数にする（H.264 の決まり）', () => {
    const size = targetSize(1919, 1081)
    expect(size.width % 2).toBe(0)
    expect(size.height % 2).toBe(0)
    expect(targetSize(641, 361)).toEqual({ width: 642, height: 362 })
  })
})

describe('targetBitrate', () => {
  it('20分未満は 2.5Mbps、20分以上は 1.8Mbps', () => {
    expect(targetBitrate(19 * 60 + 59)).toBe(2_500_000)
    expect(targetBitrate(20 * 60)).toBe(1_800_000)
  })

  it('1時間の動画が 1GB 未満に収まる', () => {
    const bytes = ((targetBitrate(3600) + 128_000) * 3600) / 8
    expect(bytes).toBeLessThan(1024 ** 3)
  })
})

describe('parseFrameRate', () => {
  it.each([
    ['30/1', 30],
    ['60', 60],
    ['0/0', 0],
    ['', 0],
    [undefined, 0],
    ['abc', 0],
  ])('%p → %p', (value, expected) => {
    expect(parseFrameRate(value)).toBe(expected)
  })

  it('30000/1001 は 29.97', () => {
    expect(parseFrameRate('30000/1001')).toBeCloseTo(29.97, 2)
  })
})

describe('hasIndexAtStart', () => {
  it('目次（moov）が映像データ（mdat）より前にあれば true', () => {
    expect(hasIndexAtStart(concat(box('ftyp', 16), box('moov', 100), box('mdat', 50)))).toBe(true)
    expect(hasIndexAtStart(concat(box('ftyp', 16), box('free', 8), box('moov', 100)))).toBe(true)
  })

  it('映像データが先に来れば false（撮ったままの動画）', () => {
    expect(hasIndexAtStart(concat(box('ftyp', 16), box('mdat', 500), box('moov', 100)))).toBe(false)
  })

  it('読んだ範囲に見つからなければ false', () => {
    expect(hasIndexAtStart(concat(box('ftyp', 16), box('free', 32)))).toBe(false)
    expect(hasIndexAtStart(new Uint8Array(0))).toBe(false)
  })

  it('壊れた大きさ（0 や 8 未満）でも、止まらずに false を返す', () => {
    const broken = box('ftyp', 16)
    new DataView(broken.buffer).setUint32(0, 0)
    expect(hasIndexAtStart(broken)).toBe(false)
  })

  it('大きさが 64 ビットで書かれた箱も読める', () => {
    const large = new Uint8Array(24)
    const view = new DataView(large.buffer)
    view.setUint32(0, 1)
    large.set([...'free'].map((c) => c.charCodeAt(0)), 4)
    view.setBigUint64(8, 24n)
    expect(hasIndexAtStart(concat(box('ftyp', 16), large, box('moov', 10)))).toBe(true)
  })
})
