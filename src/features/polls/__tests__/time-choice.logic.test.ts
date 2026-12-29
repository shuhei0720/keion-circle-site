import { rangeLabel, type TimeRange } from '../candidates.logic'
import {
  OTHER,
  addTyped,
  changeTyped,
  chooseLength,
  firstPick,
  isReady,
  lengthChoices,
  lengthLabel,
  parsePick,
  pickedRanges,
  removeTyped,
  startChoices,
  toggleStart,
  typedProblem,
  type TimePick,
} from '../time-choice.logic'

/** `13:00/17:00` の形から、時間を作る */
const ranges = (...values: string[]): TimeRange[] => values.map((value) => ({ start: value.split('/')[0], end: value.split('/')[1] }))
const starts = (length: number, ...used: string[]) => startChoices(String(length), ranges(...used)).map(rangeLabel)

describe('長さのボタン', () => {
  it('はじめは2〜5時間。最後に使った長さがほかのものなら、短い順に足す', () => {
    expect(lengthChoices([], []).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間'])
    expect(lengthChoices([], ranges('13:00/17:00', '10:00/16:00')).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間'])
    expect(lengthChoices([], ranges('10:00/16:00')).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間', '6時間'])
    expect(lengthChoices(ranges('19:00/20:30'), []).map(lengthLabel)).toEqual(['1時間30分', '2時間', '3時間', '4時間', '5時間'])
    // 終わりの無いものは、長さが分からないので飛ばす
    expect(lengthChoices(ranges('19:00/'), ranges('10:00/16:00')).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間', '6時間'])
    expect(lengthLabel(45)).toBe('45分')
  })
})

describe('「何時から何時」のボタン', () => {
  it('1日を時間幅で区切る。すき間も重なりも無い', () => {
    expect(starts(120)).toEqual(['10:00〜12:00', '12:00〜14:00', '14:00〜16:00', '16:00〜18:00', '18:00〜20:00', '20:00〜22:00'])
    expect(starts(180)).toEqual(['10:00〜13:00', '13:00〜16:00', '16:00〜19:00', '19:00〜22:00'])
    expect(starts(240)).toEqual(['10:00〜14:00', '14:00〜18:00', '18:00〜22:00'])
    expect(starts(300)).toEqual(['10:00〜15:00', '15:00〜20:00'])
  })

  it('同じ長さで使った時間があれば、最後に使ったものに区切りを合わせる。長さが違うものと、終わりの無いものは見ない', () => {
    expect(starts(240, '19:00/', '18:00/21:00', '13:00/17:00', '10:00/14:00')).toEqual(['9:00〜13:00', '13:00〜17:00', '17:00〜21:00'])
    expect(starts(180, '09:30/12:30')).toEqual(['9:30〜12:30', '12:30〜15:30', '15:30〜18:30', '18:30〜21:30'])
  })

  it('9時から23時までに収める。使った時間は、その外でも出す', () => {
    expect(starts(120, '21:00/23:00')).toEqual(['9:00〜11:00', '11:00〜13:00', '13:00〜15:00', '15:00〜17:00', '17:00〜19:00', '19:00〜21:00', '21:00〜23:00'])
    expect(starts(120, '21:01/23:01').at(-1)).toBe('21:01〜23:01')
    expect(starts(120, '08:00/10:00')[0]).toBe('8:00〜10:00')
    expect(starts(180, '22:00/01:00')).toEqual(['10:00〜13:00', '13:00〜16:00', '16:00〜19:00', '19:00〜22:00', '22:00〜翌1:00'])
    expect(starts(900, '13:00/04:00')).toEqual(['13:00〜翌4:00'])
  })

  it('短い長さでも7つまで。使った時間は必ず入る', () => {
    expect(starts(60)).toHaveLength(7)
    expect(starts(60)[0]).toBe('10:00〜11:00')
    expect(starts(60, '18:00/19:00')).toEqual(['16:00〜17:00', '17:00〜18:00', '18:00〜19:00', '19:00〜20:00', '20:00〜21:00', '21:00〜22:00', '22:00〜23:00'])
  })
})

/** 選んだ時間を、画面に出る形で見る */
const shown = (pick: TimePick) => pickedRanges(pick).map(rangeLabel)
const press = (pick: TimePick, ...starts: string[]) => starts.reduce(toggleStart, pick)

describe('はじめの形', () => {
  it('長さだけが選んであり、時間は選んでいない。長さは最後に使ったもの。無ければ4時間', () => {
    expect(firstPick([], [])).toEqual({ length: '240', starts: [], typed: [] })
    expect(firstPick([], ranges('19:00/', '18:00/21:00')).length).toBe('180')
    expect(firstPick(ranges('10:00/12:00'), ranges('18:00/21:00'))).toEqual({ length: '120', starts: [], typed: [] })
    expect(firstPick(ranges('19:00/'), ranges('18:00/21:00')).length).toBe('180')
    // 始まりと終わりが同じ候補は保存できないが、もし入っていても、画面が開けなくならないようにする
    expect(firstPick([], ranges('10:00/10:00', '18:00/21:00')).length).toBe('180')
    expect(lengthChoices([], ranges('10:00/10:00')).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間'])
  })

  it('時間を1つ選ぶまで、日は押せない', () => {
    expect(isReady(firstPick([], []))).toBe(false)
    expect(isReady(press(firstPick([], []), '10:00'))).toBe(true)
  })
})

describe('いくつでも選ぶ', () => {
  const three = chooseLength(firstPick([], []), '180', [])

  it('ボタンは押すたびに足され、もう一度押すと外れる。押した順でなく、早い順に並ぶ', () => {
    const pick = press(three, '16:00', '10:00')
    expect(shown(pick)).toEqual(['10:00〜13:00', '16:00〜19:00'])
    expect(shown(press(pick, '16:00'))).toEqual(['10:00〜13:00'])
  })

  it('「ほかの時間」も、ボタンと一緒に、いくつでも選べる。終わりは長さから決まり、日をまたぐこともある', () => {
    const pick = addTyped(addTyped(press(three, '10:00', '13:00'), []), [])
    // はじめの時刻は、いちばん遅いものの1時間あと。ボタンにある時刻は飛ばす
    expect(shown(pick)).toEqual(['10:00〜13:00', '13:00〜16:00', '14:00〜17:00', '15:00〜18:00'])
    const [first, second] = pick.typed
    expect(shown(changeTyped(pick, second.key, { ...second, start: '21:30' }))).toEqual(['10:00〜13:00', '13:00〜16:00', '14:00〜17:00', '21:30〜翌0:30'])
    expect(shown(removeTyped(pick, first.key))).toEqual(['10:00〜13:00', '13:00〜16:00', '15:00〜18:00'])
  })

  it('外してから足しても、行の番号は重ならない', () => {
    const two = addTyped(addTyped(three, []), [])
    const again = addTyped(removeTyped(two, two.typed[0].key), [])
    expect(new Set(again.typed.map((row) => row.key)).size).toBe(2)
  })

  it('足した行のはじめの時刻は、まだ無いもの。ボタンのすぐ後ろの時刻や、日をまたぐ時刻になることもある', () => {
    expect(addTyped(three, []).typed[0].start).toBe('11:00')
    expect(addTyped(chooseLength(three, '120', []), []).typed[0].start).toBe('11:00')
    expect(addTyped(press(three, '19:00'), ranges('23:00/02:00')).typed[0].start).toBe('21:00')
    expect(addTyped(press(chooseLength(three, '180', ranges('23:00/02:00')), '23:00'), ranges('23:00/02:00')).typed[0].start).toBe('00:00')
  })

  it('ボタンと同じ時間を手で入れても、1つに数える', () => {
    const pick = addTyped(press(three, '10:00'), [])
    const same = changeTyped(pick, 0, { start: '10:00', end: '' })
    expect(shown(same)).toEqual(['10:00〜13:00'])
    expect(isReady(same)).toBe(true)
  })

  it('時刻を空にした行があると、日は押せない。理由が分かる', () => {
    const pick = addTyped(press(three, '10:00'), [])
    const empty = changeTyped(pick, 0, { start: '', end: '' })
    expect(typedProblem(empty, empty.typed[0])).toBe('始まりの時刻を入れてください')
    // 空の行は数えない。ほかに選んである時間は、そのまま残る
    expect(shown(empty)).toEqual(['10:00〜13:00'])
    expect(isReady(empty)).toBe(false)
    expect(isReady(removeTyped(empty, 0))).toBe(true)
  })
})

describe('「ほか」（始まりと終わりを手で入れる）', () => {
  const pick = chooseLength(press(chooseLength(firstPick([], []), '180', []), '10:00', '13:00'), OTHER, [])

  it('いま選んでいる時間が、そのまま直せる行になる。選んでいなければ、1行だけ出る', () => {
    expect(pick.typed).toEqual([
      { key: 0, start: '10:00', end: '13:00' },
      { key: 1, start: '13:00', end: '16:00' },
    ])
    expect(shown(chooseLength(firstPick([], []), OTHER, []))).toEqual(['10:00〜14:00'])
  })

  it('何も選ばずに「ほか」をのぞいて、長さに戻しても、時間は選ばれない。直した行と、自分で足した行は残る', () => {
    const peek = chooseLength(firstPick([], []), OTHER, [])
    expect(shown(chooseLength(peek, '240', []))).toEqual([])
    expect(shown(chooseLength(changeTyped(peek, 0, { start: '10:00', end: '15:00' }), '240', []))).toEqual(['10:00〜14:00'])
    // 行を足したら、1行目も使うつもりとみなす
    expect(shown(chooseLength(addTyped(peek, []), '240', []))).toEqual(['10:00〜14:00', '11:00〜15:00'])
  })

  it('長さの違う時間や、終わりの無い時間を、いくつでも足せる', () => {
    const more = addTyped(changeTyped(pick, 1, { start: '15:00', end: '20:30' }), [])
    expect(shown(more)).toEqual(['10:00〜13:00', '15:00〜20:30', '16:00〜21:30'])
    const open = addTyped(changeTyped(pick, 1, { start: '19:00', end: '' }), [])
    expect(shown(open)).toEqual(['10:00〜13:00', '19:00', '20:00'])
    expect(isReady(open)).toBe(true)
  })

  it('全部外しても、また足せる', () => {
    const none = removeTyped(removeTyped(pick, 0), 1)
    expect(isReady(none)).toBe(false)
    expect(isReady(addTyped(none, []))).toBe(true)
  })

  it('始まりが同じで終わりだけが違う行が2つあると、両方に理由が出る。まったく同じなら1つに数える', () => {
    const repeated = changeTyped(pick, 1, { start: '10:00', end: '15:00' })
    expect(repeated.typed.map((row) => typedProblem(repeated, row))).toEqual(['同じ時刻から始まる時間が、もう1つあります', '同じ時刻から始まる時間が、もう1つあります'])
    expect(isReady(repeated)).toBe(false)
    const same = changeTyped(pick, 1, { start: '10:00', end: '13:00' })
    expect(isReady(same)).toBe(true)
    expect(shown(same)).toEqual(['10:00〜13:00'])
  })

  it('終わりが前の時刻になっている行からは、長さを写さない', () => {
    const wrong = changeTyped(pick, 1, { start: '18:00', end: '17:00' })
    expect(typedProblem(wrong, wrong.typed[1])).toBe('終わりが、始まりより前の時刻になっています')
    expect(addTyped(wrong, []).typed.at(-1)).toEqual({ key: 2, start: '19:00', end: '' })
  })

  it('始まりを空にした行があっても、足せる', () => {
    const empty = changeTyped(removeTyped(pick, 1), 0, { start: '', end: '' })
    expect(addTyped(empty, []).typed.at(-1)).toMatchObject({ key: 1, start: '15:00' })
  })
})

describe('長さを選び直す', () => {
  const four = firstPick([], [])

  it('選んだ時間は、その始まりが入る区切りに変わる。同じ区切りになれば1つにまとまる', () => {
    expect(shown(chooseLength(press(four, '14:00', '18:00'), '120', []))).toEqual(['14:00〜16:00', '18:00〜20:00'])
    expect(shown(chooseLength(press(four, '14:00', '18:00'), '180', []))).toEqual(['13:00〜16:00', '16:00〜19:00'])
    const two = chooseLength(four, '120', [])
    expect(shown(chooseLength(press(two, '10:00', '12:00'), '240', []))).toEqual(['10:00〜14:00'])
    // 何も選んでいなければ、変えても選ばれない
    expect(shown(two)).toEqual([])
  })

  it('入る区切りがボタンに無ければ、始まりを変えずに、手で入れる行にする', () => {
    // 1時間のボタンは7つまでなので、18時台は出ない
    const short = chooseLength(press(chooseLength(four, '120', []), '10:00', '18:00'), '60', [])
    expect(short).toMatchObject({ starts: ['10:00'], typed: [{ start: '18:00', end: '19:00' }] })
    // いちばん早い区切りより前
    expect(chooseLength(press(four, '10:00'), '240', ranges('15:00/19:00'))).toMatchObject({ starts: [], typed: [{ start: '10:00', end: '14:00' }] })
  })

  it('手で入れた始まりは変わらない。区切りと同じ始まりなら、ボタンが選ばれる', () => {
    const typed = (start: string) => changeTyped(addTyped(four, []), 0, { start, end: '' })
    expect(chooseLength(typed('09:30'), '120', [])).toMatchObject({ starts: [], typed: [{ start: '09:30', end: '11:30' }] })
    expect(chooseLength(typed('11:00'), '120', [])).toMatchObject({ starts: [], typed: [{ start: '11:00' }] })
    expect(chooseLength(typed('16:00'), '120', [])).toMatchObject({ starts: ['16:00'], typed: [] })
  })

  it('「ほか」から長さに戻すと、始まりを残して、終わりが長さから決まる', () => {
    const other = changeTyped(chooseLength(four, OTHER, []), 0, { start: '11:15', end: '' })
    expect(shown(chooseLength(other, '120', []))).toEqual(['11:15〜13:15'])
  })
})

describe('parsePick（端末に残した、選んでいる時間を読む）', () => {
  const pick: TimePick = { length: '180', starts: ['13:00', '16:00'], typed: [{ key: 4, start: '19:00', end: '' }, { key: 7, start: '', end: '', isSuggested: true }] }

  it('残したものを、そのまま読む。番号は付け直す', () => {
    expect(parsePick(JSON.parse(JSON.stringify(pick)))).toEqual({ ...pick, typed: [{ key: 0, start: '19:00', end: '' }, { key: 1, start: '', end: '', isSuggested: true }] })
    expect(parsePick({ length: OTHER, starts: [], typed: [] })).toEqual({ length: OTHER, starts: [], typed: [] })
  })

  it.each([
    ['無い', undefined],
    ['空', null],
    ['長さが無い', { ...pick, length: undefined }],
    ['長さが数でない', { ...pick, length: 'x' }],
    ['長さが0', { ...pick, length: '0' }],
    ['長さが分でない', { ...pick, length: '1e-9' }],
    ['始まりが並びでない', { ...pick, starts: '13:00' }],
    ['始まりが空', { ...pick, starts: [''] }],
    ['始まりの形が違う', { ...pick, starts: ['25:00'] }],
    ['手で入れた行の形が違う', { ...pick, typed: [{ start: '19:00' }] }],
  ])('形が違えば使わない: %s', (_label, raw) => {
    expect(parsePick(raw)).toBeNull()
  })
})
