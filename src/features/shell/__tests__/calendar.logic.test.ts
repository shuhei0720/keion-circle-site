import { calendarLinks } from '../calendar.logic'

const at = (kind: 'activity' | 'event', id: string, date: string | null) => ({ kind, id, date: date ? new Date(`${date}:00.000Z`) : null })

describe('calendarLinks（カレンダーの日付から行く先）', () => {
  it('予定が1つの日は、その予定のページへ送る', () => {
    expect(calendarLinks([at('activity', 'a1', '2027-01-11T19:00'), at('event', 'e1', '2027-01-23T18:00')])).toEqual([
      ['2027-01-11', '/activity-schedules/a1'],
      ['2027-01-23', '/events/e1'],
    ])
  })

  it('同じ日に2つ以上あれば、その月の一覧へ送る', () => {
    const sameDay = [at('activity', 'a1', '2027-01-11T13:00'), at('event', 'e1', '2027-01-11T19:00')]
    expect(calendarLinks(sameDay)).toEqual([['2027-01-11', '/schedule?month=2027-01']])
    expect(calendarLinks([...sameDay, at('activity', 'a2', '2027-01-11T21:00')])).toEqual([['2027-01-11', '/schedule?month=2027-01']])
  })

  it('日の変わり目（23:59 と 0:00）は、別の日として数える', () => {
    expect(calendarLinks([at('activity', 'a1', '2027-01-31T23:59'), at('activity', 'a2', '2027-02-01T00:00')])).toEqual([
      ['2027-01-31', '/activity-schedules/a1'],
      ['2027-02-01', '/activity-schedules/a2'],
    ])
  })

  it('日時が決まっていない予定は、入れない', () => {
    expect(calendarLinks([at('event', 'e1', null)])).toEqual([])
    expect(calendarLinks([])).toEqual([])
  })
})
