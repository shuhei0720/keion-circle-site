import { ValidationError } from '@/lib/errors'
import { parseWallClock } from '@/lib/wallclock'
import {
  buildCalendarFeed,
  buildIcs,
  buildScheduleCopyText,
  countAttendance,
  googleCalendarUrl,
  instrumentName,
  asksAttendance,
  isAwaitingReport,
  mapSearchUrl,
  parseScheduleInput,
  parseSongs,
  pickedInstrument,
  songInstrument,
  loggedInstrument,
  carriedMapUrl,
  refreshMapUrl,
  schedulePath,
  songLinkLabel,
  soonLabel,
  splitUpcomingPast,
  unansweredAttendance,
  toAttendanceStatus,
} from '../schedule.logic'

const at = (value: string) => parseWallClock(value)!
// 日本時刻 2026-12-25 12:00
const NOW = new Date('2026-12-25T03:00:00.000Z')

describe('toAttendanceStatus / countAttendance', () => {
  it('列を足す前の行（値が無い・知らない値）は「参加」として扱う', () => {
    expect(toAttendanceStatus(undefined)).toBe('yes')
    expect(toAttendanceStatus('')).toBe('yes')
    expect(toAttendanceStatus('participating')).toBe('yes')
  })

  it('参加・未定・不参加を数える', () => {
    const rows = [{ status: 'yes' }, { status: 'yes' }, { status: 'maybe' }, { status: 'no' }, { status: 'no' }, { status: 'no' }]
    expect(countAttendance(rows)).toEqual({ yes: 2, maybe: 1, no: 3 })
  })

  it('誰も答えていなければすべて 0', () => {
    expect(countAttendance([])).toEqual({ yes: 0, maybe: 0, no: 0 })
  })
})

describe('schedulePath', () => {
  it('練習とライブで行き先が変わる', () => {
    expect(schedulePath('activity', 'a1')).toBe('/activity-schedules/a1')
    expect(schedulePath('event', 'e1')).toBe('/events/e1')
  })
})

describe('unansweredAttendance', () => {
  const members = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

  it('不参加・未定と答えた人は、回答済みに数える。退会した人の回答は無視する', () => {
    const attendees = [{ user: { id: 'a' }, status: 'no' }, { user: { id: 'c' }, status: 'maybe' }, { user: { id: 'gone' }, status: 'yes' }]
    expect(unansweredAttendance(members, attendees)).toEqual([{ id: 'b' }])
  })

  it('だれも答えていなければ全員、全員が答えていれば空', () => {
    expect(unansweredAttendance(members, [])).toEqual(members)
    expect(unansweredAttendance(members, members.map((user) => ({ user })))).toEqual([])
  })
})

describe('splitUpcomingPast', () => {
  const items = [
    { id: '昨日', date: at('2026-12-24T19:00') },
    { id: '今日の朝（開始時刻は過ぎた）', date: at('2026-12-25T09:00') },
    { id: '来週', date: at('2027-01-01T13:00') },
    { id: '明日', date: at('2026-12-26T13:00') },
    { id: '先月', date: at('2026-11-20T13:00') },
    { id: '日付なし', date: null },
  ]

  it('当日は開始時刻を過ぎても「これから」に残す', () => {
    const { upcoming } = splitUpcomingPast(items, NOW)
    expect(upcoming.map((i) => i.id)).toEqual(['今日の朝（開始時刻は過ぎた）', '明日', '来週', '日付なし'])
  })

  it('終わった予定は新しい順', () => {
    const { past } = splitUpcomingPast(items, NOW)
    expect(past.map((i) => i.id)).toEqual(['昨日', '先月'])
  })

  it('日本時刻の 15:00 を過ぎても、当日の予定は「これから」のまま（23:59 まで）', () => {
    const tonight = [{ id: '今夜', date: at('2026-12-25T19:00') }]
    for (const utc of ['2026-12-25T06:00:00.000Z', '2026-12-25T09:59:00.000Z', '2026-12-25T14:59:00.000Z']) {
      expect(splitUpcomingPast(tonight, new Date(utc)).upcoming).toHaveLength(1)
    }
    // 日本時刻 12/26 0:00
    expect(splitUpcomingPast(tonight, new Date('2026-12-25T15:00:00.000Z')).past).toHaveLength(1)
  })
})

it('asksAttendance: 始まった予定の出欠は聞かない。日時が未定なら聞く', () => {
  expect(asksAttendance({ date: at('2026-12-25T12:01') }, NOW)).toBe(true)
  expect(asksAttendance({ date: at('2026-12-25T12:00') }, NOW)).toBe(false)
  expect(asksAttendance({ date: null }, NOW)).toBe(true)
})

describe('isAwaitingReport', () => {
  it('開始時刻を過ぎていて報告が無ければ報告待ち', () => {
    expect(isAwaitingReport({ date: at('2026-12-25T11:59'), reportPostId: null }, NOW)).toBe(true)
  })

  it('開始時刻ちょうどから報告待ちになる', () => {
    expect(isAwaitingReport({ date: at('2026-12-25T12:00'), reportPostId: null }, NOW)).toBe(true)
    expect(isAwaitingReport({ date: at('2026-12-25T12:01'), reportPostId: null }, NOW)).toBe(false)
  })

  it('報告があれば報告待ちではない', () => {
    expect(isAwaitingReport({ date: at('2026-12-20T13:00'), reportPostId: 'p1' }, NOW)).toBe(false)
  })

  it('日付の無い予定は報告待ちにしない', () => {
    expect(isAwaitingReport({ date: null, reportPostId: null }, NOW)).toBe(false)
  })
})

describe('parseSongs', () => {
  it('保存されている JSON を読む', () => {
    const json = JSON.stringify([
      { title: '課題曲A', sheetUrl: 'https://example.com/a.pdf', youtubeUrl: 'https://youtu.be/x', parts: [{ instrument: 'vocal', player: '渡辺' }] },
    ])
    expect(parseSongs(json)).toEqual([
      { title: '課題曲A', sheetUrl: 'https://example.com/a.pdf', youtubeUrl: 'https://youtu.be/x', parts: [{ instrument: 'vocal', player: '渡辺' }] },
    ])
  })

  it('空いている担当に入った印を読む。名前の無い担当の印と、形の違う印は捨てる', () => {
    const [instrument, player] = ['vocal', '渡辺']
    const parts = [{ instrument, player, slot: true }, { instrument, player: ' ', slot: true }, { instrument, player, slot: 'true' }, { instrument, player, slot: false }]
    expect(parseSongs(JSON.stringify([{ title: '曲', parts }]))[0].parts).toEqual([{ instrument, player, slot: true }, { instrument, player: '' }, { instrument, player }, { instrument, player }])
  })

  it.each([null, undefined, '', '{こわれた', '"文字列"', '{"title":"配列ではない"}'])('読めない値 %p は空の一覧', (json) => {
    expect(parseSongs(json)).toEqual([])
  })

  it('欠けている項目は空文字で埋め、中身の無い曲は捨てる', () => {
    const json = JSON.stringify([{ title: '曲だけ' }, {}, { parts: 'だめ', title: '  ' }, null, 3])
    expect(parseSongs(json)).toEqual([{ title: '曲だけ', sheetUrl: '', youtubeUrl: '', parts: [] }])
  })

  it('一覧の楽器が名前で入っている担当（以前のデータ）は、キーにそろえて読む。書いた名前とキーは、そのまま', () => {
    const instruments = ['ドラム', 'ギター', 'その他', 'drums', 'guitar', 'タンバリン', 'ドラムス']
    const json = JSON.stringify([{ title: '曲', parts: instruments.map((instrument) => ({ instrument, player: '' })) }])
    expect(parseSongs(json)[0].parts.map((part) => part.instrument)).toEqual(['drums', 'guitar', 'other', 'drums', 'guitar', 'タンバリン', 'ドラムス'])
  })
})

describe('instrumentName', () => {
  it('保存値を日本語にする（以前の値 guitar も読める）', () => {
    expect(instrumentName('electric_guitar')).toBe('エレキギター')
    expect(instrumentName('guitar')).toBe('ギター')
  })

  it('知らない値はそのまま出す', () => {
    expect(instrumentName('サックス')).toBe('サックス')
  })
})

describe('songInstrument', () => {
  it.each([
    // 一覧の楽器と、以前の値
    ['bass', 'bass'],
    ['other', 'other'],
    ['guitar', 'guitar'],
    // 一覧の楽器を、名前や印で書いたもの
    ['ベース', 'bass'],
    ['🎸ベース', 'bass'],
    ['🎸 ベース', 'bass'],
    ['🎸 リード', 'lead_guitar'],
    ['🎵 🎸ベース', 'bass'],
    ['🎤', 'vocal'],
    // 半角カナで書いても、同じ楽器
    ['ﾍﾞｰｽ', 'bass'],
    // 「ギター」は、以前の値にそろえる（同じ「🎸ギター」を、2つの値にしない）
    ['ギター', 'guitar'],
    ['🎸ギター', 'guitar'],
    ['その他', 'other'],
    ['🎵', 'other'],
    // 一覧に無い楽器は、名前のまま
    ['タンバリン', 'タンバリン'],
    ['  タンバリン\n', 'タンバリン'],
    ['🎵タンバリン', 'タンバリン'],
    ['トランペット', 'トランペット'],
    ['🎺', 'トランペット'],
    ['ﾀﾝﾊﾞﾘﾝ', 'タンバリン'],
    ['ＤＪ', 'DJ'],
    // 配列の名前として読まない
    ['constructor', 'constructor'],
  ])('%p を %p にする', (raw, saved) => {
    expect(songInstrument(raw)).toBe(saved)
    // 保存した値を読み直しても、変わらない（予定を直すたびに、値が変わらない）
    expect(songInstrument(saved)).toBe(saved)
  })

  it('20文字ちょうどは通り、21文字は断る', () => {
    expect(songInstrument('あ'.repeat(20))).toHaveLength(20)
    expect(() => songInstrument('あ'.repeat(21))).toThrow('楽器の名前は20文字以内')
    // 印を取ってから数える
    expect(songInstrument(`🎵${'あ'.repeat(20)}`)).toHaveLength(20)
    // 絵文字を並べて長くした名前は、印を外して読まずに断る（外しながら読むと、長い入力で止まる）
    expect(() => songInstrument(`${'🎸'.repeat(20_000)}x`)).toThrow('楽器の名前は20文字以内')
    // 重ねる記号を並べて長くした名前は、幅をそろえずに断る（そろえると、長い入力で止まる）
    const normalize = jest.spyOn(String.prototype, 'normalize')
    expect(() => songInstrument(`a${'\u0301'.repeat(20_000)}${'\u0316'.repeat(20_000)}`)).toThrow('楽器の名前は20文字以内')
    expect(normalize).not.toHaveBeenCalled()
    normalize.mockRestore()
  })

  it.each(['', '   ', null, undefined, 3, ['bass']])('空や文字でない値 %p は断る', (raw) => {
    expect(() => songInstrument(raw)).toThrow(new ValidationError('楽器を選んでください'))
  })
})

describe('pickedInstrument', () => {
  it('「その他」に名前を書いたときだけ、名前を使う', () => {
    expect(pickedInstrument('other', 'タンバリン')).toBe('タンバリン')
    expect(pickedInstrument('other', '')).toBe('other')
    expect(pickedInstrument('other', '   ')).toBe('other')
    // 選び直したあとに、欄に残っていた名前
    expect(pickedInstrument('bass', 'タンバリン')).toBe('bass')
    expect(pickedInstrument('', 'タンバリン')).toBe('')
  })
})

describe('loggedInstrument', () => {
  it('書いた名前は、記録に残さない', () => {
    expect(loggedInstrument('bass')).toBe('bass')
    expect(loggedInstrument('guitar')).toBe('guitar')
    expect(loggedInstrument('タンバリン')).toBe('custom')
  })
})

describe('parseScheduleInput', () => {
  const base = { kind: 'activity', title: ' 定期練習 ', date: '2027-01-11T18:00', location: 'スタジオ梅田', locationUrl: '', content: ' 持ち物：楽器 ' }

  it('地図の URL は2000文字まで', () => {
    const url = (length: number) => `https://maps.example/${'a'.repeat(length - 21)}`
    expect(parseScheduleInput({ ...base, locationUrl: url(2000) }).locationUrl).toHaveLength(2000)
    expect(() => parseScheduleInput({ ...base, locationUrl: url(2001) })).toThrow('地図の URL が長すぎます')
  })

  it('地図の URL の長さは、保存する形でも見る（日本語は伸びる。通った値は、もう一度渡しても通る）', () => {
    // 日本語1文字は、保存する形では9文字になる。21 + 9 × 219 = 1992文字、220文字なら2001文字
    const url = (length: number) => `https://maps.example/${'あ'.repeat(length)}`
    const saved = parseScheduleInput({ ...base, locationUrl: url(219) }).locationUrl
    expect(saved).toHaveLength(1992)
    expect(parseScheduleInput({ ...base, locationUrl: saved ?? '' }).locationUrl).toBe(saved)
    expect(() => parseScheduleInput({ ...base, locationUrl: url(220) })).toThrow('地図の URL が長すぎます')
  })

  it('長すぎる地図の URL は、URL として読まずに断る', () => {
    // 重ねる記号を何万個も並べたホスト名。URL として読ませると、長さの2乗の時間がかかる（この数で数秒）
    const started = Date.now()
    expect(() => parseScheduleInput({ ...base, locationUrl: `https://a${'\u0301\u0316'.repeat(40_000)}.com/` })).toThrow(ValidationError)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('担当の楽器は、一覧の値か、書いた名前で保存する', () => {
    const parts = [
      { instrument: 'bass', player: '佐藤' },
      { instrument: ' タンバリン ', player: '鈴木' },
      { instrument: 'ドラム', player: '高橋' },
      { instrument: '', player: '田中' },
    ]
    const { songs } = parseScheduleInput({ ...base, kind: 'event', songs: JSON.stringify([{ title: '課題曲A', parts }]) })
    expect(songs[0].parts.map((part) => part.instrument)).toEqual(['bass', 'タンバリン', 'drums', 'other'])
  })

  it('担当の楽器の名前が長すぎるときは断る', () => {
    const songs = JSON.stringify([{ title: '課題曲A', parts: [{ instrument: 'あ'.repeat(21), player: '佐藤' }] }])
    expect(() => parseScheduleInput({ ...base, kind: 'event', songs })).toThrow('楽器の名前は20文字以内')
  })

  it('前後の空白を落として保存する形にする', () => {
    const input = parseScheduleInput(base)
    expect(input).toMatchObject({ kind: 'activity', title: '定期練習', location: 'スタジオ梅田', content: '持ち物：楽器', songs: [] })
    expect(input.date.toISOString()).toBe('2027-01-11T18:00:00.000Z')
  })

  it('題名と場所は1行にする（題名は、メールの件名になる）', () => {
    expect(parseScheduleInput({ ...base, title: '定期練習\r\nBcc: x', location: 'スタジオ梅田\n2階' })).toMatchObject({ title: '定期練習 Bcc: x', location: 'スタジオ梅田 2階' })
  })

  it('場所は100文字まで', () => {
    expect(parseScheduleInput({ ...base, location: 'あ'.repeat(100) }).location).toHaveLength(100)
    expect(() => parseScheduleInput({ ...base, location: 'あ'.repeat(101) })).toThrow('場所は100文字以内')
  })

  it('地図の URL が空なら、場所の名前から自動で作る', () => {
    expect(parseScheduleInput(base).locationUrl).toBe(mapSearchUrl('スタジオ梅田'))
  })

  it('場所も URL も空なら null のまま', () => {
    const input = parseScheduleInput({ ...base, location: '', locationUrl: '' })
    expect(input.location).toBeNull()
    expect(input.locationUrl).toBeNull()
  })

  it.each([
    [{ title: '' }, 'タイトル'],
    [{ title: 'あ'.repeat(101) }, '100文字'],
    [{ date: '' }, '日時'],
    [{ date: '2027-02-30T10:00' }, '日時'],
    [{ endTime: '18:00' }, '終わりが、始まりと同じ時刻'],
    [{ endTime: '17:59' }, '終わりが、始まりより前の時刻'],
    [{ endTime: '26:00' }, '終わりの時刻が正しくありません'],
    [{ kind: 'party' }, '種類'],
    [{ locationUrl: 'javascript:alert(1)' }, 'URL'],
    [{ locationUrl: 'maps.google.com' }, 'URL'],
  ])('不正な入力 %p は拒否する', (override, message) => {
    expect(() => parseScheduleInput({ ...base, ...override })).toThrow(ValidationError)
    expect(() => parseScheduleInput({ ...base, ...override })).toThrow(message)
  })

  it('タイトルはちょうど100文字まで通す', () => {
    expect(parseScheduleInput({ ...base, title: 'あ'.repeat(100) }).title).toHaveLength(100)
  })

  it('内容は2万文字まで', () => {
    expect(parseScheduleInput({ ...base, content: 'あ'.repeat(20000) }).content).toHaveLength(20000)
    // 前後の空白は数えない
    expect(parseScheduleInput({ ...base, content: ` ${'あ'.repeat(20000)}\n` }).content).toHaveLength(20000)
    expect(() => parseScheduleInput({ ...base, content: 'あ'.repeat(20001) })).toThrow('内容が長すぎます')
  })

  it('ライブは課題曲を受け取る。練習では課題曲を捨てる', () => {
    const songs = JSON.stringify([{ title: '課題曲A', sheetUrl: '', youtubeUrl: '', parts: [] }])
    expect(parseScheduleInput({ ...base, kind: 'event', songs }).songs).toHaveLength(1)
    expect(parseScheduleInput({ ...base, kind: 'activity', songs }).songs).toEqual([])
  })

  it('課題曲の URL が http(s) でなければ拒否する', () => {
    const songs = JSON.stringify([{ title: '課題曲A', sheetUrl: 'javascript:alert(1)', youtubeUrl: '', parts: [] }])
    expect(() => parseScheduleInput({ ...base, kind: 'event', songs })).toThrow('楽譜')
  })

  it('課題曲の URL は2000文字まで。長すぎるものは、URL として読まずに断る', () => {
    const url = (length: number) => `https://example.com/${'a'.repeat(length - 20)}`
    const songs = (song: object) => JSON.stringify([{ title: '課題曲A', sheetUrl: '', youtubeUrl: '', parts: [], ...song }])
    expect(parseScheduleInput({ ...base, kind: 'event', songs: songs({ sheetUrl: url(2000), youtubeUrl: url(2000) }) }).songs).toHaveLength(1)
    expect(() => parseScheduleInput({ ...base, kind: 'event', songs: songs({ sheetUrl: url(2001) }) })).toThrow('楽譜')
    expect(() => parseScheduleInput({ ...base, kind: 'event', songs: songs({ youtubeUrl: url(2001) }) })).toThrow('YouTube')
    // 重ねる記号を何万個も並べたホスト名。URL として読ませると、長さの2乗の時間がかかる（この数で数秒）
    const slow = `https://a${'\u0301\u0316'.repeat(40_000)}.com/`
    const started = Date.now()
    expect(() => parseScheduleInput({ ...base, kind: 'event', songs: songs({ sheetUrl: slow }) })).toThrow('楽譜')
    expect(() => parseScheduleInput({ ...base, kind: 'event', songs: songs({ youtubeUrl: slow }) })).toThrow('YouTube')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('carriedMapUrl', () => {
  it('自動で作った地図は引き継がない（場所を変えて登録したとき、新しい場所で作る）', () => {
    expect(carriedMapUrl({ location: 'スタジオ梅田', locationUrl: mapSearchUrl('スタジオ梅田') })).toBe('')
    expect(carriedMapUrl({ location: null, locationUrl: null })).toBe('')
    // 編集して保存した URL は、記号の書き方が変わる。昔の予定は、場所の前後に空白が残っている
    expect(carriedMapUrl({ location: "Joe's Bar", locationUrl: new URL(mapSearchUrl("Joe's Bar")).toString() })).toBe('')
    expect(carriedMapUrl({ location: 'スタジオ梅田 ', locationUrl: mapSearchUrl('スタジオ梅田') })).toBe('')
  })

  it('自分で貼った地図は引き継ぐ', () => {
    expect(carriedMapUrl({ location: 'スタジオ梅田', locationUrl: 'https://studio.example/umeda' })).toBe('https://studio.example/umeda')
  })
})

describe('refreshMapUrl', () => {
  const auto = (location: string) => ({ location, locationUrl: mapSearchUrl(location) })

  it('場所を書き換えたら、自動で作った地図の URL も新しい場所で作り直す', () => {
    const next = { location: 'スタジオ難波', locationUrl: mapSearchUrl('スタジオ梅田') }
    expect(refreshMapUrl(next, auto('スタジオ梅田'))).toBe(mapSearchUrl('スタジオ難波'))
  })

  it('場所を消したら、地図の URL も消す', () => {
    expect(refreshMapUrl({ location: null, locationUrl: mapSearchUrl('スタジオ梅田') }, auto('スタジオ梅田'))).toBeNull()
  })

  it('自分で貼った URL（お店のページなど）は、場所を書き換えても残す', () => {
    const previous = { location: 'スタジオ梅田', locationUrl: 'https://studio.example/umeda' }
    expect(refreshMapUrl({ location: 'スタジオ梅田 B室', locationUrl: 'https://studio.example/umeda' }, previous)).toBe('https://studio.example/umeda')
  })

  it('フォームで URL を書き換えたら、それを使う', () => {
    expect(refreshMapUrl({ location: 'スタジオ難波', locationUrl: 'https://studio.example/namba' }, auto('スタジオ梅田'))).toBe('https://studio.example/namba')
  })

  it('場所が同じなら、何も変えない', () => {
    expect(refreshMapUrl(auto('スタジオ梅田'), auto('スタジオ梅田'))).toBe(mapSearchUrl('スタジオ梅田'))
  })
})

describe('カレンダー連携', () => {
  it('題名や場所に改行（CR だけ・CRLF を含む）や制御文字を混ぜても、行は増えない', () => {
    const ics = buildIcs(
      { id: 'a1', title: '練習\rATTENDEE:mailto:x@evil.example\r\nDESCRIPTION:偽の説明\n3行目', date: parseWallClock('2027-01-11T19:00')!, endsAt: null, location: 'スタジオ\u0000A\tB' },
      'https://example.com/activity-schedules/a1',
      new Date('2026-12-25T03:00:00.000Z')
    )
    const lines = ics.split('\r\n')
    expect(lines.filter((line) => line.startsWith('ATTENDEE') || line.startsWith('DESCRIPTION'))).toEqual([])
    expect(lines.filter((line) => line.startsWith('SUMMARY:'))).toEqual(['SUMMARY:練習\\nATTENDEE:mailto:x@evil.example\\nDESCRIPTION:偽の説明\\n3行目'])
    expect(lines.filter((line) => line.startsWith('LOCATION:'))).toEqual(['LOCATION:スタジオ A B'])
    // 行の区切りは CRLF だけ
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
  })

  const item = { id: 's1', title: '定期練習', date: at('2027-01-11T18:00'), endsAt: null, location: 'スタジオ, 梅田' }

  it('Google カレンダーには本来の時刻（UTC）で渡す。18:00 開始は 09:00Z', () => {
    const url = new URL(googleCalendarUrl(item, 'https://example.com/activity-schedules/s1'))
    expect(url.searchParams.get('dates')).toBe('20270111T090000Z/20270111T110000Z')
    expect(url.searchParams.get('text')).toBe('定期練習')
    expect(url.searchParams.get('location')).toBe('スタジオ, 梅田')
  })

  it('終わりの時刻があれば、その長さで入る。次の日に終わるときも', () => {
    const until = (end: string) => ({ ...item, endsAt: at(end) })
    expect(new URL(googleCalendarUrl(until('2027-01-11T21:30'), 'https://example.com/')).searchParams.get('dates')).toBe('20270111T090000Z/20270111T123000Z')
    expect(buildIcs(until('2027-01-12T01:00'), 'https://example.com/', NOW)).toContain('DTEND:20270111T160000Z')
  })

  it('iCalendar も本来の時刻で書き、区切り文字を逃がす', () => {
    const ics = buildIcs(item, 'https://example.com/activity-schedules/s1', NOW)
    expect(ics).toContain('DTSTART:20270111T090000Z')
    expect(ics).toContain('DTEND:20270111T110000Z')
    expect(ics).toContain('LOCATION:スタジオ\\, 梅田')
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
  })
})

describe('buildScheduleCopyText', () => {
  it('日時は保存された数字のまま（9時間ずれない）', () => {
    const text = buildScheduleCopyText(
      { kind: 'activity', title: '定期練習', date: at('2027-01-11T19:00'), endsAt: null, afterParty: true, location: 'スタジオ梅田', locationUrl: 'https://maps.example/x', content: '持ち物：楽器', songs: [] },
      'https://example.com/activity-schedules/s1'
    )
    expect(text).toContain('■ 日時: 2027年1月11日(月) 19:00\n')
    expect(text).toContain('■ 場所: スタジオ梅田')
    expect(text).toContain('■ 懇親会: あり\n')
    expect(text.endsWith('出欠はこちらから\nhttps://example.com/activity-schedules/s1')).toBe(true)
  })

  it('課題曲は、楽譜の URL と日本語の楽器名を入れる。担当者が空のパートは省く', () => {
    const text = buildScheduleCopyText(
      {
        kind: 'event', title: '春の発表会', date: null, endsAt: null, afterParty: null, location: null, locationUrl: null, content: null,
        songs: [{ title: '課題曲A', sheetUrl: 'https://example.com/a.pdf', youtubeUrl: 'https://youtu.be/x', parts: [{ instrument: 'electric_guitar', player: '伊藤' }, { instrument: 'drums', player: '' }] }],
      },
      'https://example.com/events/e1'
    )
    expect(text).toContain('■ 課題曲1: 課題曲A')
    expect(text).not.toContain('懇親会')
    expect(text).toContain('担当: 🎸\u00a0伊藤')
    expect(text).not.toContain('🥁')
    expect(text).toContain('楽譜: https://example.com/a.pdf')
    expect(text).toContain('YouTube: https://youtu.be/x')
    expect(text).not.toContain('日時')
  })

  it('曲名の無い課題曲は「（曲名なし）」と書く。曲名があれば、そのまま', () => {
    const part = { instrument: 'bass', player: '伊藤' }
    const text = buildScheduleCopyText(
      {
        kind: 'event', title: '春の発表会', date: null, endsAt: null, afterParty: null, location: null, locationUrl: null, content: null,
        songs: [{ title: '課題曲A', sheetUrl: '', youtubeUrl: '', parts: [part] }, { title: '', sheetUrl: '', youtubeUrl: '', parts: [part] }],
      },
      'https://example.com/events/e1'
    )
    expect(text).toContain('■ 課題曲1: 課題曲A\n')
    expect(text).toContain('■ 課題曲2: （曲名なし）\n')
  })
})

it.each([
  ['2026-12-25T09:00', '今日'],
  ['2026-12-26T00:00', '明日'],
  ['2027-01-01T23:00', 'あと7日'],
  ['2027-01-02T00:00', null],
  ['2026-12-24T23:59', null],
])('近い予定の目印: %s', (value, label) => expect(soonLabel(at(value), new Date('2026-12-25T03:00:00Z'))).toBe(label))

describe('カレンダーアプリが読みに来る中身', () => {
  const item = { id: 'c1', title: '定期練習', date: parseWallClock('2027-01-16T13:00')!, endsAt: null, location: null, detailUrl: 'https://example.com/activity-schedules/c1', updatedAt: new Date('2027-01-10T03:00:00.000Z') }

  it('名前と更新の間隔が入り、予定が1件ずつ続く', () => {
    const lines = buildCalendarFeed([item, { ...item, id: 'c2', title: 'ライブ', location: '梅田, 難波' }]).split('\r\n')
    expect(lines.slice(0, 9)).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//BOLD Keion//Member Site//JA',
      'METHOD:PUBLISH',
      'NAME:BOLD 軽音',
      'X-WR-CALNAME:BOLD 軽音',
      'X-WR-TIMEZONE:Asia/Tokyo',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
      'X-PUBLISHED-TTL:PT1H',
    ])
    expect(lines.slice(9, 17)).toEqual([
      'BEGIN:VEVENT',
      'UID:c1@bold-keion',
      'DTSTAMP:20270110T030000Z',
      'DTSTART:20270116T040000Z',
      'DTEND:20270116T060000Z',
      'SUMMARY:定期練習',
      'URL:https://example.com/activity-schedules/c1',
      'END:VEVENT',
    ])
    expect(lines).toContain('LOCATION:梅田\\, 難波')
    expect(lines.slice(-2)).toEqual(['END:VCALENDAR', ''])
  })

  it('予定が無くても、正しい入れ物になる。題名に改行があっても、行は増えない', () => {
    expect(buildCalendarFeed([])).not.toContain('VEVENT')
    expect(buildCalendarFeed([{ ...item, title: '練習\r\nATTENDEE:x' }]).split('\r\n')).toHaveLength(buildCalendarFeed([item]).split('\r\n').length)
  })
})

it.each([
  ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'YouTube'],
  ['https://youtu.be/aqz-KE-bpKQ', 'YouTube'],
  ['https://drive.google.com/file/d/abc/view', '音源'],
  ['https://youtube.com.example.com/a', '音源'],
])('課題曲のリンクは、行き先に合わせた名前にする: %s', (url, label) => {
  expect(songLinkLabel(url)).toBe(label)
})
