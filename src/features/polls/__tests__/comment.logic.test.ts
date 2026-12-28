import { commentLine, commentLines, shownComment, uprightParts } from '../comment.logic'

const chars = (count: number) => 'あ'.repeat(count)

describe('表の中のコメント', () => {
  it('60文字まではそのまま、61文字からは途中まで出す', () => {
    expect(shownComment(chars(60))).toEqual({ shown: chars(60), more: false })
    expect(shownComment(chars(61))).toEqual({ shown: `${chars(50)}…`, more: true })
  })

  it('1行の長さは、いちばん長いコメントに合わせる。20文字まで。だれも書いていなければ0', () => {
    expect(commentLine([])).toBe(0)
    expect(commentLine(['', 'あい', 'あいう'])).toBe(3)
    expect(commentLine([chars(60)])).toBe(20)
    // 半角の英字は短く数える
    expect(commentLine(['abcde'])).toBe(3)
    // 絵文字と半角の大文字は、文字の数どおりに数えると、最後の1文字が隣の人の列に回る
    expect(commentLine(['了解です👍'])).toBe(6)
    expect(commentLine(['MTG'])).toBe(3)
    expect(commentLine(['WWW'])).toBe(4)
  })

  it('行の数は、足りなくならないように数える', () => {
    expect(commentLines(chars(20), 20)).toBe(1)
    expect(commentLines(chars(21), 20)).toBe(2)
    expect(commentLines(chars(38), 20)).toBe(2)
    expect(commentLines(chars(39), 20)).toBe(3)
  })

  it.each([
    ['17日は13:00から', ['17', '13', '00']],
    ['13:00-15:00なら', ['13', '00', '15', '00']],
    ['会費は3,000円', []],
    ['1/9 か 2027年', []],
    ['（17日/18日）', ['17', '18']],
    ['10:00/13:00', []],
    ['19:00,20:00', []],
    ['https://example.com/a12', []],
  ])('「%s」で立てて書く数字', (text, expected) => {
    const parts = uprightParts(text)
    expect(parts.filter(({ upright }) => upright).map(({ part }) => part)).toEqual(expected)
    expect(parts.map(({ part }) => part).join('')).toBe(text)
  })
})
