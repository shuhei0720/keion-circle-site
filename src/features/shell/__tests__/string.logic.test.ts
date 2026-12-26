import { displacement, navigationTarget, ringTime, stringPath, type Pluck } from '../string.logic'

const tone = { frequency: 6, damping: 3 }
const pluck = (at: number): Pluck => ({ at, amount: 10, time: 1000 })
/** 弦の上の、細かく区切った位置 */
const along = Array.from({ length: 101 }, (_, i) => i / 100)

describe('弦の揺れ', () => {
  it('両端は動かない', () => {
    for (const now of [1000, 1040, 1300]) {
      expect(displacement(0, pluck(0.3), now, tone)).toBeCloseTo(0)
      expect(displacement(1, pluck(0.3), now, tone)).toBeCloseTo(0)
    }
  })

  it.each([0.25, 0.5, 0.8])('はじいた直後は、はじいた位置（%s）がいちばん大きく動く', (at) => {
    const offsets = along.map((x) => displacement(x, pluck(at), 1000, tone))
    const peak = along[offsets.indexOf(Math.max(...offsets))]
    expect(Math.abs(peak - at)).toBeLessThanOrEqual(0.06)
    expect(Math.max(...offsets)).toBeGreaterThan(8)
    expect(Math.max(...offsets)).toBeLessThanOrEqual(10.5)
  })

  it('決めた時間のあとは、目に見えないほど小さくなっている', () => {
    const end = 1000 + ringTime(10, tone)
    expect(end).toBeGreaterThan(1500)
    for (const x of along) expect(Math.abs(displacement(x, pluck(0.3), end, tone))).toBeLessThan(0.3)
  })

  it('端ぎりぎりをはじいても、形が崩れない', () => {
    for (const at of [0, 1, -5, 7]) for (const x of along) expect(Math.abs(displacement(x, pluck(at), 1000, tone))).toBeLessThanOrEqual(12)
  })

  it('はじいていなければ、まっすぐな線にする', () => {
    expect(stringPath(300, 12, [], 0, tone)).toBe('M0 12H300')
    expect(stringPath(300, 12, [pluck(0.5)], 1010, tone)).toMatch(/^M0 12(L[\d.]+ -?[\d.]+)+$/)
  })
})

describe('移動中にするリンクの判定', () => {
  const here = 'https://example.com/posts?month=2026-12'
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: true }
  const link = (href: string, extra: { target?: string; download?: boolean } = {}) => ({ href, target: extra.target ?? '', hasAttribute: (name: string) => name === 'download' && extra.download === true })

  it('サイトの中の別のページなら、行き先を返す', () => {
    expect(navigationTarget(link('https://example.com/schedule'), plain, here)).toBe('/schedule')
    expect(navigationTarget(link('https://example.com/posts?month=2026-11'), plain, here)).toBe('/posts?month=2026-11')
    // いまのページへのリンクは、着く前の移動をやめるときに押される。呼び出し側で見分ける
    expect(navigationTarget(link('https://example.com/posts?month=2026-12'), plain, here)).toBe('/posts?month=2026-12')
  })

  it.each([
    ['よそのサイト', link('https://maps.example.org/')],
    ['別のタブで開くリンク', link('https://example.com/schedule', { target: '_blank' })],
    ['ダウンロード', link('https://example.com/schedule', { download: true })],
    ['ファイルを返す受け口', link('https://example.com/api/schedule/ics?id=1')],
    ['同じページの中への移動', link('https://example.com/posts?month=2026-12#comments')],
    ['メールのリンク', link('mailto:someone@example.com')],
  ])('%s では、移動中にしない', (_, target) => expect(navigationTarget(target, plain, here)).toBeNull())

  it('新しいタブで開く操作（Ctrl・⌘・中央ボタン）では、移動中にしない', () => {
    for (const click of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      expect(navigationTarget(link('https://example.com/schedule'), { ...plain, ...click }, here)).toBeNull()
    }
  })
})
