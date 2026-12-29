import { parse246Table, parseStudiolPage, parseStudiolSlots } from '../openings.logic'

const DAY = '2037-02-07'
const at = (hour: number, minute = 0) => hour * 60 + minute
/** 30分ごとの空き枠を、`from` から `count` 個 */
const slots = (roomId: number, from: string, count: number, day = DAY, className = 'sche-pub') =>
  Array.from({ length: count }, (_, i) => {
    const minutes = Number(from.slice(0, 2)) * 60 + Number(from.slice(3)) + i * 30
    return { roomId, className, start: `${day} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00` }
  })
const rooms = (...timings: [number, string][]) => new Map(timings)
const parse = (json: unknown, timings = rooms([1, '60'])) => parseStudiolSlots(json, DAY, timings)

describe('スタジオルの店のページ', () => {
  it('聞くときの印と、部屋ごとの始められる時刻を読む。形が変わっていたら例外', () => {
    const html = '<li class="room" room-id="2878" startTime="0" maxnum="99"></li><li room-id="2879" startTime="60"></li><script>data: { \'_token\' : \'abc123\' }</script>'
    expect(parseStudiolPage(html)).toEqual({ token: 'abc123', timings: rooms([2878, '0'], [2879, '60']) })
    expect(parseStudiolPage(html, [2879]).timings).toEqual(rooms([2878, '0'], [2879, 'skip']))
    for (const broken of ['', '\'_token\' : \'abc123\'', '<li room-id="1" startTime="0">', html.replace('startTime="60"', 'startTime="15"')]) expect(() => parseStudiolPage(broken)).toThrow('studiol page changed')
  })
})

describe('スタジオルの空き', () => {
  it('続いている枠をつなげて、始められる時刻ごとに、使える終わりを出す', () => {
    expect(parse(slots(1, '13:00', 4))).toEqual([
      { from: at(13), to: at(15) },
      { from: at(13, 30), to: at(14, 30) },
      { from: at(14), to: at(15) },
    ])
  })

  it('毎時0分だけ・30分だけの部屋は、その時刻からしか始められない', () => {
    expect(parse(slots(1, '13:00', 5), rooms([1, '0']))).toEqual([{ from: at(13), to: at(15) }, { from: at(14), to: at(15) }])
    expect(parse(slots(1, '13:00', 5), rooms([1, '30']))).toEqual([{ from: at(13, 30), to: at(15, 30) }, { from: at(14, 30), to: at(15, 30) }])
  })

  it('1時間に足りない空きと、間の空いた枠はつなげない', () => {
    expect(parse(slots(1, '13:00', 1))).toEqual([])
    expect(parse([...slots(1, '13:00', 1), ...slots(1, '14:00', 1)])).toEqual([])
    expect(parse(slots(1, '13:00', 2))).toEqual([{ from: at(13), to: at(14) }])
  })

  it('別の部屋の枠はつなげない。同じ始まりなら、長く使える部屋を残す', () => {
    const both = rooms([1, '60'], [2, '60'])
    expect(parse([...slots(1, '13:00', 1), ...slots(2, '13:30', 1)], both)).toEqual([])
    expect(parse([...slots(1, '13:00', 2), ...slots(2, '13:00', 6)], both)[0]).toEqual({ from: at(13), to: at(16) })
  })

  it('見ない部屋・選べない枠・ほかの日を除く', () => {
    expect(parse(slots(1, '13:00', 4), rooms([1, 'skip'], [2, '0']))).toEqual([])
    expect(parse(slots(1, '13:00', 4, DAY, 'sche-pub sche-limit'))).toEqual([])
    expect(parse(slots(1, '13:00', 4, '2037-02-06'))).toEqual([])
  })

  it('翌日の朝6時までは、その日の続きとしてつなげる', () => {
    const night = [...slots(1, '23:00', 2), ...slots(1, '00:00', 14, '2037-02-08')]
    const found = parse(night, rooms([1, '0']))
    expect(found[0]).toEqual({ from: at(23), to: at(30) })
    expect(found.at(-1)).toEqual({ from: at(29), to: at(30) })
  })

  it('空の答えは、空きなし。形が変わっていたら例外', () => {
    expect(parse([])).toEqual([])
    for (const broken of [null, {}, 'ng', [{}], [null], [{ roomId: 1 }], [{ roomId: '1', start: `${DAY} 13:00:00` }], [{ roomId: 1, start: `${DAY}T13:00:00` }], slots(9, '13:00', 4)]) expect(() => parse(broken)).toThrow('studiol slots changed')
  })
})

describe('スタジオ246 の空き', () => {
  const cell = (time: string, hours: string, state = 'posi', day = DAY) => `<td class='x' data-date='${day}' data-time='${time}' data-possible_times='${hours}' state='${state}'></td>`

  it('始める時刻ごとに、いちばん長く使える終わりを出す', () => {
    expect(parse246Table(cell('13:00', '1,2,3') + cell('14:00', '1,2') + cell('24:00', '1,2'), DAY)).toEqual([
      { from: at(13), to: at(16) },
      { from: at(14), to: at(16) },
      { from: at(24), to: at(26) },
    ])
  })

  it('間の長さが抜けていれば、予約できる終わりを並べる。ほかの部屋で埋まれば、並べない', () => {
    expect(parse246Table(cell('13:00', '1,3'), DAY)).toEqual([{ from: at(13), to: at(16), ends: [at(14), at(16)] }])
    expect(parse246Table(cell('13:00', '1,3') + cell('13:00', '1,2'), DAY)).toEqual([{ from: at(13), to: at(16) }])
  })

  it('埋まっている枠・電話の枠・ほかの日は入れない', () => {
    expect(parse246Table(cell('13:00', '', 'full') + cell('14:00', '', 'tel') + cell('15:00', '1', 'tel') + cell('10:00', '1', 'past_tel') + cell('16:00', '1', 'posi', '2037-02-08'), DAY)).toEqual([])
  })

  it('同じ時刻が2回出たら、長いほうを残す。翌朝6時より先は数えない', () => {
    expect(parse246Table(cell('13:00', '1') + cell('13:00', '1,2') + cell('28:00', '1,2,3,4'), DAY)).toEqual([{ from: at(13), to: at(15) }, { from: at(28), to: at(30) }])
  })

  it('その日の枠が1つも無ければ、形が変わったとみなして例外', () => {
    expect(() => parse246Table('<html></html>', DAY)).toThrow('246 table changed')
    expect(() => parse246Table(cell('13:00', '1', 'open'), DAY)).toThrow('246 table changed')
    expect(() => parse246Table(cell('13:00', '1', 'posi', '2037-02-08'), DAY)).toThrow('246 table changed')
  })
})
