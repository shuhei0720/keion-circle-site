import { INSTRUMENT_CHOICES } from '@/features/members/members.types'
import { SONG_INSTRUMENTS, instrumentName } from '@/features/schedule/schedule.logic'
import { instrumentChoice, instrumentMark } from '../instruments'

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

it('選ぶ欄には、絵文字と名前の両方を出す', () => {
  expect(instrumentChoice('ボーカル')).toBe('🎤\u00a0ボーカル')
  expect(instrumentChoice('ベース')).toBe('🎸\u00a0ベース')
})
