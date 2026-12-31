import { SONG_INSTRUMENTS, songInstrument } from '@/features/schedule/schedule.logic'
import { describePart, draftSchedule, nextSchedules, reportState, todayProgress, withoutDraft } from '../schedule-result.logic'

/** 壁時計時刻（日本時間の見た目を、UTC として持つ） */
const wall = (iso: string) => new Date(`${iso}:00.000Z`)
/** 日本時間の時刻を、本来の時刻にする */
const jst = (iso: string) => new Date(`${iso}:00+09:00`)

describe('nextSchedules', () => {
  const now = jst('2027-01-10T12:00')
  const item = (id: string, date: string | null, myStatus: 'yes' | null = null) => ({ id, date: date ? wall(date) : null, myStatus })

  it('出欠を答えていない予定も入れて、近い順に3件まで返す', () => {
    const schedules = [item('d', '2027-01-20T19:00'), item('b', '2027-01-12T19:00'), item('a', '2027-01-11T19:00', 'yes'), item('c', '2027-01-13T19:00')]
    expect(nextSchedules(schedules, now).map(({ id }) => id)).toEqual(['a', 'b', 'c'])
    expect(nextSchedules(schedules.slice(0, 2), now).map(({ id }) => id)).toEqual(['b', 'd'])
  })

  it('きのうまでの予定は入れない。きょうの予定は、始まっていても入れる。日時が未定の予定は最後', () => {
    const schedules = [item('未定', null), item('きのう', '2027-01-09T23:00'), item('きょう', '2027-01-10T09:00')]
    expect(nextSchedules(schedules, now).map(({ id }) => id)).toEqual(['きょう', '未定'])
  })

  it('きょう、もう始まった予定は、3件の数に入れない（きょうの予定が3件とも始まっていても、次の予定が抜けない）', () => {
    const today = [item('朝', '2027-01-10T09:00'), item('午前', '2027-01-10T10:00'), item('昼前', '2027-01-10T11:00')]
    const ahead = [item('夜', '2027-01-10T19:00'), item('あした', '2027-01-11T19:00'), item('来週', '2027-01-17T19:00'), item('来月', '2027-02-10T19:00')]
    expect(nextSchedules([...ahead, ...today], now).map(({ id }) => id)).toEqual(['朝', '午前', '昼前', '夜', 'あした', '来週'])
    // 始まる時刻ちょうどは、始まった予定
    expect(nextSchedules([item('ちょうど', '2027-01-10T12:00'), ...ahead], now).map(({ id }) => id)).toEqual(['ちょうど', '夜', 'あした', '来週'])
  })
})

describe('nextSchedules（日をまたぐ予定）', () => {
  // 日本時間の 1月11日 0:30。きのうの 22:00 に始まり、きょうの 5:00 に終わる予定の最中
  const now = jst('2027-01-11T00:30')
  const item = (id: string, date: string, endsAt: string | null = null) => ({ id, date: wall(date), endsAt: endsAt ? wall(endsAt) : null })
  const ahead = [item('昼', '2027-01-11T13:00'), item('あした', '2027-01-12T19:00')]

  it('きのう始まって、まだ終わっていない予定は、いちばん前に入る（数には入れない）', () => {
    const overnight = item('夜通し', '2027-01-10T22:00', '2027-01-11T05:00')
    expect(nextSchedules([...ahead, overnight, item('来週', '2027-01-18T19:00'), item('再来週', '2027-01-25T19:00')], now).map(({ id }) => id)).toEqual(['夜通し', '昼', 'あした', '来週'])
  })

  it('きのうのうちに終わった予定と、終わりの時刻の無いきのうの予定は、入れない。終わりの時刻ちょうども入れない', () => {
    const ended = [item('終わった', '2027-01-10T19:00', '2027-01-10T23:00'), item('終わりなし', '2027-01-10T22:00'), item('ちょうど', '2027-01-10T22:00', '2027-01-11T00:30')]
    expect(nextSchedules([...ended, ...ahead], now).map(({ id }) => id)).toEqual(['昼', 'あした'])
  })
})

describe('draftSchedule（下書きの、もとの予定）', () => {
  const schedules = [{ kind: 'activity' as const, id: 'a1', title: '4月の練習', date: wall('2027-04-10T19:00'), endsAt: null }]
  const dateLabel = ({ date }: { date: Date | null }) => (date ? date.toISOString().slice(0, 10) : '未定')

  it('一覧にある予定は、題名と日付を付ける。同じ予定の下書きが2つあっても、どちらにも付く', () => {
    const expected = { kind: 'activity', id: 'a1', path: '/activity-schedules/a1', title: '4月の練習', date: '2027-04-10' }
    expect([1, 2].map(() => draftSchedule({ kind: 'activity', id: 'a1' }, schedules, dateLabel))).toEqual([expected, expected])
  })

  it('一覧に無い（古い）予定は、種類・ID・path だけ。同じ ID でも、種類が違えば別の予定', () => {
    expect(draftSchedule({ kind: 'event', id: 'old' }, schedules, dateLabel)).toEqual({ kind: 'event', id: 'old', path: '/events/old' })
    expect(draftSchedule({ kind: 'event', id: 'a1' }, schedules, dateLabel)).toEqual({ kind: 'event', id: 'a1', path: '/events/a1' })
  })

  it('予定から書きはじめた下書きでなければ null', () => {
    expect(draftSchedule(null, schedules, dateLabel)).toBeNull()
  })
})

describe('todayProgress', () => {
  const start = { date: wall('2027-01-10T18:00'), endsAt: null }

  it('きょうの予定は、始まる時刻から付く。始まる前と、次の日からは付かない', () => {
    expect(todayProgress(start, jst('2027-01-10T17:59'))).toBeNull()
    expect(todayProgress(start, jst('2027-01-10T18:00'))).toBe('きょう、もう始まった（終わりの時刻は無い）')
    expect(todayProgress(start, jst('2027-01-10T23:59'))).toBe('きょう、もう始まった（終わりの時刻は無い）')
    expect(todayProgress(start, jst('2027-01-11T00:00'))).toBeNull()
  })

  it('終わりの時刻があれば、開催中か、もう終わったかを分ける', () => {
    const withEnd = { ...start, endsAt: wall('2027-01-10T21:00') }
    expect(todayProgress(withEnd, jst('2027-01-10T20:59'))).toBe('きょう、開催中')
    expect(todayProgress(withEnd, jst('2027-01-10T21:00'))).toBe('きょう、もう終わった')
  })

  it('日時が未定の予定には付かない', () => {
    expect(todayProgress({ date: null, endsAt: null }, jst('2027-01-10T18:00'))).toBeNull()
  })

  it('日をまたぐ予定は、0時を過ぎても、終わりの時刻までは開催中', () => {
    const overnight = { date: wall('2027-01-10T22:00'), endsAt: wall('2027-01-11T01:00') }
    expect(todayProgress(overnight, jst('2027-01-10T23:59'))).toBe('きょう、開催中')
    expect(todayProgress(overnight, jst('2027-01-11T00:30'))).toBe('日をまたいで、開催中')
    expect(todayProgress(overnight, jst('2027-01-11T01:00'))).toBeNull()
  })
})

describe('reportState', () => {
  const now = jst('2027-01-10T12:00')
  const past = { date: wall('2027-01-09T19:00'), reportPostId: null, draftPostId: null }

  it('公開した報告があれば、その path。下書きより先に見る', () => {
    expect(reportState({ ...past, reportPostId: 'p1', draftPostId: 'p2' }, now, true)).toEqual({ report: '/posts/p1' })
  })

  it('下書きは、管理者にだけ「下書きがある」と編集画面を返す。メンバーには「まだ書かれていない」のまま', () => {
    const drafted = { ...past, draftPostId: 'p2' }
    expect(reportState(drafted, now, true)).toEqual({ report: '下書きがある', report_draft: { id: 'p2', edit_path: '/posts/p2/edit' } })
    expect(reportState(drafted, now, false)).toEqual({ report: 'まだ書かれていない' })
  })

  it('報告も下書きも無ければ、始まった予定は「まだ書かれていない」、これからの予定は null', () => {
    expect(reportState(past, now, true)).toEqual({ report: 'まだ書かれていない' })
    expect(reportState({ ...past, date: wall('2027-01-10T12:01') }, now, true)).toEqual({ report: null })
    expect(reportState({ ...past, date: null }, now, true)).toEqual({ report: null })
  })
})

describe('withoutDraft', () => {
  const schedules = [{ id: 'a', draftPostId: null }, { id: 'b', draftPostId: 'p2' }]

  it('下書きのある予定は、まだ書いていない予定から外す', () => {
    expect(withoutDraft(schedules)).toEqual([{ id: 'a', draftPostId: null }])
  })
})

describe('describePart', () => {
  it('楽器は、保存した値でも名前でも、名前で返す。印は、返事に書く形', () => {
    expect(describePart({ instrument: 'drums', player: 'そうた' })).toEqual({ instrument: 'ドラム', mark: '🥁', player: 'そうた' })
    expect(describePart({ instrument: 'cajon', player: '' })).toEqual({ instrument: 'カホン', mark: '🥁カホン', player: '' })
    // 名前で保存されている、以前のデータ
    expect(describePart({ instrument: 'ボーカル', player: 'さくら' })).toEqual({ instrument: 'ボーカル', mark: '🎤', player: 'さくら' })
    expect(describePart({ instrument: 'guitar', player: 'みなみ' })).toEqual({ instrument: 'ギター', mark: '🎸ギター', player: 'みなみ' })
    // 一覧に無い楽器
    expect(describePart({ instrument: 'タンバリン', player: 'みなみ' })).toEqual({ instrument: 'タンバリン', mark: '🎵タンバリン', player: 'みなみ' })
  })

  it('渡した名前と印を、変更の道具にそのまま書かれても、保存してある値に戻る', () => {
    for (const key of [...SONG_INSTRUMENTS, 'guitar', 'タンバリン']) {
      const { instrument, mark } = describePart({ instrument: key, player: '' })
      expect(songInstrument(instrument)).toBe(key)
      expect(songInstrument(mark)).toBe(key)
    }
  })
})
