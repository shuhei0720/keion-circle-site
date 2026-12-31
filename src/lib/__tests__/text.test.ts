import { cutText, evenWidth, isTooLongUrl, oneLine, searchWords } from '../text'

describe('cutText', () => {
  it('上限までなら、そのまま', () => {
    expect(cutText('練習🎸', 4)).toBe('練習🎸')
  })

  it('絵文字の途中では切らない', () => {
    expect(cutText('練習🎸', 3)).toBe('練習')
    expect(cutText('🎸🎸🎸', 4)).toBe('🎸🎸')
  })
})

describe('oneLine', () => {
  it('改行とタブは空白にし、前後の空白を落とす', () => {
    expect(oneLine(' スタジオ難波\r\n\n2階\tA ')).toBe('スタジオ難波 2階 A')
    expect(oneLine('スタジオ　難波')).toBe('スタジオ　難波')
  })

  it('文字列でなければ空', () => {
    expect(oneLine(undefined)).toBe('')
  })
})

it('searchWords は、同じことばを1つにまとめ、10個までにする', () => {
  expect(searchWords('の の ノ ﾉ')).toEqual(['の'])
  expect(searchWords(Array.from({ length: 50 }, (_, i) => i).join(' '))).toHaveLength(10)
})

describe('evenWidth', () => {
  afterEach(() => jest.restoreAllMocks())

  it('全角の英数字と半角のカタカナを、そろえる', () => {
    expect(evenWidth('ＡＢＣ１２３ ｶﾞｷﾞ ﾊﾟ')).toBe('ABC123 ガギ パ')
  })

  it('重ねる記号は、16個まで続けられる。続きすぎた分は捨てる', () => {
    expect(evenWidth(`1${'\u0300'.repeat(16)}2`)).toBe(`1${'\u0300'.repeat(16)}2`)
    expect(evenWidth(`1${'\u0300'.repeat(17)}2`)).toBe(`1${'\u0300'.repeat(16)}2`)
    expect(evenWidth(`1${'\u0300'.repeat(17)}2${'\u0323'.repeat(40)}`)).toBe(`1${'\u0300'.repeat(16)}2${'\u0323'.repeat(16)}`)
  })

  it('半角の濁点と半濁点も、重ねる記号として数える（そろえると、重ねる記号に変わる）', () => {
    expect(evenWidth(`1${'\u0300\uFF9E'.repeat(20)}`)).toBe(`1${'\u3099'.repeat(8)}${'\u0300'.repeat(8)}`)
  })

  it('2回通しても、結果は同じ（そろえると記号が増える文字でも）', () => {
    for (const text of [`a${'\u0344'.repeat(16)}`, `\u00A8${'\u0323'.repeat(16)}`, `1${'\u0300\uFF9E'.repeat(20)}`, 'ｶﾞｷﾞ ＡＢＣ　é']) {
      const once = evenWidth(text)
      expect(evenWidth(once)).toBe(once)
    }
    expect(evenWidth(`a${'\u0344'.repeat(16)}`)).toHaveLength(17)
  })

  it('重ねる記号が何万個続いても、そろえる処理には短い並びしか渡さない（長いまま渡すと、長さの2乗の時間がかかる）', () => {
    const normalize = jest.spyOn(String.prototype, 'normalize')
    evenWidth(`1${'\u0300\u0323'.repeat(20_000)}2${'\u0300\uFF9E'.repeat(20_000)}`)
    expect(normalize.mock.contexts.map((text) => String(text).length)).toEqual([34])
  })

  it.each(['\uFF9E', '\uFF9F'])('半角の濁点・半濁点だけが何万個続いても、短い並びしか渡さない: %s', (mark) => {
    const normalize = jest.spyOn(String.prototype, 'normalize')
    evenWidth(`1${mark.repeat(20_000)}`)
    expect(normalize.mock.contexts.map((text) => String(text).length)).toEqual([17])
  })

  it('重ねる記号が数百万個続いても、エラーにしない', () => {
    expect(evenWidth(`1${'\u0300'.repeat(8_000_000)}2`)).toBe(`1${'\u0300'.repeat(16)}2`)
  })

  it('そろえると重ねる記号だけになる文字は、半角の濁点と半濁点だけ（増えたら、text.ts の MARK に足す）', () => {
    const marks = /^\p{M}+$/u
    const found: string[] = []
    for (let code = 0; code <= 0x10ffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue
      const char = String.fromCodePoint(code)
      // eslint-disable-next-line no-restricted-syntax -- 文字の表を調べるので、じかに呼ぶ
      if (!marks.test(char) && marks.test(char.normalize('NFKD'))) found.push(char)
    }
    expect(found).toEqual(['\uFF9E', '\uFF9F'])
  })
})

describe('isTooLongUrl', () => {
  it('2000文字までは読む。それより長いものは読まない', () => {
    expect(isTooLongUrl('a'.repeat(2000))).toBe(false)
    expect(isTooLongUrl('a'.repeat(2001))).toBe(true)
  })
})
