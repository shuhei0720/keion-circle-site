import { INSTRUMENT_CHOICES } from '@/features/members/members.types'
import { SONG_INSTRUMENTS, instrumentName } from '@/features/schedule/schedule.logic'
import { hasInstrumentMark, instrumentChoice, instrumentMark, instrumentOfMark, instrumentText } from '../instruments'

describe('instrumentMark', () => {
  it.each([
    ['ボーカル', '🎤'],
    ['ドラム', '🥁'],
    ['キーボード', '🎹'],
    // ほかの楽器と同じ絵文字になるもの
    ['ベース', '🎸ベース'],
    ['ピアノ', '🎹ピアノ'],
    // 表に無い名前
    ['三味線', '🎵三味線'],
    ['constructor', '🎵constructor'],
    // 絵文字で始まる名前には、印を足さない（「🎵🪗アコーディオン」と二重にしない）
    ['🪗アコーディオン', '🪗アコーディオン'],
    ['🇯🇵和太鼓', '🇯🇵和太鼓'],
    ['🎸🎸', '🎸🎸'],
    // 絵文字が途中にある名前と、記号で始まる名前には、印を付ける
    ['ジャンベ😀', '🎵ジャンベ😀'],
    ['♪ギロ', '🎵♪ギロ'],
    ['★太鼓', '🎵★太鼓'],
    ['©ギロ', '🎵©ギロ'],
    // 絵で出す印（U+FE0F）の付いた文字は、絵文字として読む
    ['❤\uFE0Fハープ', '❤\uFE0Fハープ'],
    ['❤ハープ', '🎵❤ハープ'],
  ])('%s の代わりに %s を出す', (name, mark) => {
    expect(instrumentMark(name)).toBe(mark)
  })

  it('選べる楽器と以前の値は、どれも印で見分けられる', () => {
    const names = [...new Set([...INSTRUMENT_CHOICES, ...SONG_INSTRUMENTS.map(instrumentName), instrumentName('guitar')])]
    expect(new Set(names.map(instrumentMark)).size).toBe(names.length)
    // 選択肢を足したのに、印を決め忘れている
    expect(names.filter((name) => instrumentMark(name) === `🎵${name}`)).toEqual(['フルート'])
  })
})

describe('instrumentOfMark', () => {
  it.each([
    // 表にある印
    ['🎸ベース', 'ベース'],
    ['🎤', 'ボーカル'],
    ['🎹シンセ', 'シンセサイザー'],
    ['🎵', 'その他'],
    // 表に無い楽器の印
    ['🎵タンバリン', 'タンバリン'],
    // 印と名前の間を空けて書いたもの、絵文字を重ねたもの
    ['🎸 ベース', 'ベース'],
    ['🎵🎵タンバリン', 'タンバリン'],
    // 短い名前の印も、間を空けて書いたら読む
    ['🎸 リード', 'リードギター'],
    ['🎹 シンセ', 'シンセサイザー'],
    // 印が重なったものも、1回で最後まで読む（2回通して、値が変わらないように）
    ['🎵 🎸ベース', 'ベース'],
    ['🎵🎤', '🎵🎤'],
    // 印の付いていない名前
    ['タンバリン', 'タンバリン'],
    ['ベース', 'ベース'],
    ['', ''],
    // 絵文字だけ（名前が残らない）
    ['🎸🎸', '🎸🎸'],
  ])('%s を %s に戻す', (text, name) => {
    expect(instrumentOfMark(text)).toBe(name)
  })

  it('絵文字を何万個も並べた入力でも、すぐに返す（印として読まない）', () => {
    const long = '🎸'.repeat(20_000)
    expect(instrumentOfMark(`${long}x`)).toBe(`${long}x`)
    // 100文字ちょうどまでは読み、101文字からは読まない
    expect(`${'🎸'.repeat(48)} ベース`).toHaveLength(100)
    expect(instrumentOfMark(`${'🎸'.repeat(48)} ベース`)).toBe('ベース')
    expect(instrumentOfMark(`${'🎸'.repeat(49)}ベース`)).toBe(`${'🎸'.repeat(49)}ベース`)
  })

  it('印にして戻すと、もとの名前になる', () => {
    const names = [...INSTRUMENT_CHOICES, ...SONG_INSTRUMENTS.map(instrumentName), instrumentName('guitar'), 'タンバリン', '🪗アコーディオン', '🎸🎸']
    expect(names.map((name) => instrumentOfMark(instrumentMark(name)))).toEqual(names)
  })
})

describe('hasInstrumentMark', () => {
  it('表にある楽器は true、「その他」に書いた名前は false', () => {
    for (const name of ['ベース', 'ボーカル', 'その他', 'ギター']) expect(hasInstrumentMark(name)).toBe(true)
    for (const name of ['タンバリン', '🎸ベース', 'toString', '']) expect(hasInstrumentMark(name)).toBe(false)
  })
})

it('選ぶ欄には、絵文字と名前の両方を出す', () => {
  expect(instrumentChoice('ボーカル')).toBe('🎤\u00a0ボーカル')
  expect(instrumentChoice('ベース')).toBe('🎸\u00a0ベース')
})

describe('instrumentText', () => {
  it('書いた楽器は、1行にして幅をそろえる。長すぎるものは、そろえずに null', () => {
    expect(instrumentText(' ﾀﾝﾊﾞﾘﾝ\n')).toBe('タンバリン')
    expect(instrumentText('ＤＪ')).toBe('DJ')
    expect(instrumentText(undefined)).toBe('')
    expect(instrumentText('あ'.repeat(100))).toBe('あ'.repeat(100))
    expect(instrumentText('あ'.repeat(101))).toBeNull()
    // 重ねる記号を、順番を逆にして何万個も並べたもの。長すぎるので、幅をそろえる前に断る
    expect(instrumentText(`a${'\u0301'.repeat(20_000)}${'\u0316'.repeat(20_000)}`)).toBeNull()
  })
})
