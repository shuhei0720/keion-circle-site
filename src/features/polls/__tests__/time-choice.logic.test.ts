import { rangeLabel, type TimeRange } from '../candidates.logic'
import { OTHER, chooseLength, chooseStart, firstPick, lengthChoices, lengthLabel, pickedRange, startChoices } from '../time-choice.logic'

/** `13:00/17:00` の形から、時間を作る */
const ranges = (...values: string[]): TimeRange[] => values.map((value) => ({ start: value.split('/')[0], end: value.split('/')[1] }))
const starts = (length: number, ...used: string[]) => startChoices(String(length), ranges(...used)).map(rangeLabel)

describe('長さのボタン', () => {
  it('はじめは2〜5時間。最後に使った長さがほかのものなら、短い順に足す', () => {
    expect(lengthChoices([], []).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間'])
    expect(lengthChoices([], ranges('13:00/17:00', '10:00/16:00')).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間'])
    expect(lengthChoices([], ranges('10:00/16:00')).map(lengthLabel)).toEqual(['2時間', '3時間', '4時間', '5時間', '6時間'])
    expect(lengthChoices(ranges('19:00/20:30'), []).map(lengthLabel)).toEqual(['1時間30分', '2時間', '3時間', '4時間', '5時間'])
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

describe('はじめに選んでおく時間', () => {
  const first = (own: string[], recent: string[]) => firstPick(ranges(...own), ranges(...recent))

  it('最後に使った時間。無ければ4時間で14時から', () => {
    expect(pickedRange(first([], []))).toEqual({ start: '14:00', end: '18:00' })
    // 終わりの無いものは、長さが分からないので飛ばす
    const pick = first([], ['19:00/', '18:00/21:00'])
    expect(pick).toMatchObject({ length: '180', start: '18:00' })
  })

  it('編集のときは、いまの候補の時間。終わりが無ければ、手で入れる欄にする', () => {
    expect(pickedRange(first(['10:00/12:00'], ['18:00/21:00']))).toEqual({ start: '10:00', end: '12:00' })
    const pick = first(['19:00/'], ['18:00/21:00'])
    expect(pick.length).toBe(OTHER)
    expect(pickedRange(pick)).toEqual({ start: '19:00', end: '' })
  })
})

describe('選び直す', () => {
  const day = firstPick([], [])

  it('長さを変えると、始まりは、いまの始まりが入る区切りになる', () => {
    expect(rangeLabel(pickedRange(chooseLength(day, '120', [])))).toBe('14:00〜16:00')
    expect(rangeLabel(pickedRange(chooseLength(day, '180', [])))).toBe('13:00〜16:00')
    expect(chooseLength(day, '180', []).start).toBe('13:00')
  })

  it('入る区切りがボタンに無ければ、始まりを変えずに「ほかの時間」にする', () => {
    // 1時間のボタンは7つまでなので、18時台は出ない
    const short = chooseLength(chooseStart(chooseLength(day, '120', []), '18:00'), '60', [])
    expect(short.start).toBe(OTHER)
    expect(rangeLabel(pickedRange(short))).toBe('18:00〜19:00')
    // いちばん早い区切りより前
    const early = chooseLength(chooseStart(day, '10:00'), '240', ranges('15:00/19:00'))
    expect(early.start).toBe(OTHER)
    expect(rangeLabel(pickedRange(early))).toBe('10:00〜14:00')
  })

  it('手で入れた始まりは、長さを変えても変わらない', () => {
    const typed = { ...chooseStart(day, OTHER), other: { start: '09:30', end: '' } }
    const pick = chooseLength(typed, '120', [])
    expect(pick.start).toBe(OTHER)
    expect(pickedRange(pick)).toEqual({ start: '09:30', end: '11:30' })
    // 区切りと同じ始まりなら、ボタンが選ばれる
    expect(chooseLength({ ...typed, other: { start: '16:00', end: '' } }, '120', []).start).toBe('16:00')
  })

  it('「ほかの時間」は始まりだけを入れる。終わりは長さから決まり、日をまたぐこともある', () => {
    const pick = chooseStart(day, OTHER)
    expect(pick.other.start).toBe('14:00')
    expect(rangeLabel(pickedRange({ ...pick, other: { start: '21:30', end: '' } }))).toBe('21:30〜翌1:30')
    // 欄を空にしている間は、終わりも空
    expect(pickedRange({ ...pick, other: { start: '', end: '17:00' } })).toEqual({ start: '', end: '' })
  })

  it('「ほか」は、いま選んでいる時間から、始まりと終わりを直す', () => {
    const pick = chooseLength(chooseStart(day, '18:00'), OTHER, [])
    expect(pickedRange(pick)).toEqual({ start: '18:00', end: '22:00' })
    // 長さのボタンに戻しても、手で入れた始まりは残る
    expect(pickedRange(chooseLength({ ...pick, other: { start: '11:15', end: '' } }, '120', []))).toEqual({ start: '11:15', end: '13:15' })
  })
})
