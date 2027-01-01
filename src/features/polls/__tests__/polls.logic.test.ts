import { ValidationError } from '@/lib/errors'
import {
  allAnswers,
  answersFrom,
  attendanceFromAnswers,
  buildPollCopyText,
  buildReminderText,
  namesToRemind,
  groupByDay,
  canManagePoll,
  defaultChoice,
  followSchedule,
  followScheduleInList,
  isBlankComment,
  isPastDeadline,
  parseAnswers,
  parsePollInput,
  partlyAnswered,
  periodValue,
  tallyPoll,
  toPollStatus,
  topOptions,
  unansweredMembers,
  waitingNames,
} from '../polls.logic'
import type { PollDetail } from '../polls.types'

const person = (id: string) => ({ id, name: `${id}さん`, avatarUrl: null })
/** 日本時刻の日時を、本来の時刻（now に渡す形）にする */
const jst = (iso: string) => new Date(`${iso}:00+09:00`)
const guest = (name: string, answers: Record<string, 'yes' | 'maybe' | 'no'> = {}) => ({ id: `g-${name}`, name, comment: null, answers })
const at = (iso: string) => new Date(`${iso}:00.000Z`)
const option = (id: string, iso: string, end?: string) => ({ id, startsAt: at(iso), endsAt: end ? at(end) : null })

const rawInput = (over: Record<string, unknown> = {}) => ({
  title: ' 1月の練習 ',
  description: '',
  kind: 'activity',
  location: '',
  locationUrl: '',
  deadline: '',
  options: ['2027-01-11T19:00', '2027-01-18T19:00'],
  ...over,
})

const manyOptions = (count: number) => Array.from({ length: count }, (_, i) => `2027-01-${String((i % 28) + 1).padStart(2, '0')}T${String(10 + Math.floor(i / 28)).padStart(2, '0')}:00`)

describe('parsePollInput', () => {
  it('前後の空白を取り、候補を日時の順に並べる', () => {
    const input = parsePollInput(rawInput({ options: ['2027-01-18T19:00', '2027-01-11T19:00'] }))
    expect(input.title).toBe('1月の練習')
    expect(input.options).toEqual([{ startsAt: at('2027-01-11T19:00'), endsAt: null }, { startsAt: at('2027-01-18T19:00'), endsAt: null }])
    expect(input.description).toBeNull()
    expect(input.deadline).toBeNull()
  })

  it('題名と場所は1行にする。場所は100文字まで', () => {
    expect(parsePollInput(rawInput({ title: '1月の練習\r\nBcc: x', location: 'スタジオ梅田\n2階' }))).toMatchObject({ title: '1月の練習 Bcc: x', location: 'スタジオ梅田 2階' })
    expect(() => parsePollInput(rawInput({ location: 'あ'.repeat(101) }))).toThrow('場所は100文字以内')
  })

  it('同じ日時の候補は1つにまとめ、空の行は無視する', () => {
    const input = parsePollInput(rawInput({ options: ['2027-01-11T19:00', '', '2027-01-11T19:00', '  '] }))
    expect(input.options).toHaveLength(1)
  })

  it('候補の日時は、入力した数字のまま保存する（19:00 と入れたら 19:00）', () => {
    expect(parsePollInput(rawInput({ options: ['2027-01-11T19:00'] })).options[0].startsAt.toISOString()).toBe('2027-01-11T19:00:00.000Z')
  })

  it.each(['2027-01-11', '2027-01-11T', '2027-01-11T9:00'])('開始時刻の無い候補（%s）は、0:00 にせずに断る', (value) => {
    expect(() => parsePollInput(rawInput({ options: [value] }))).toThrow('候補の始まりの時刻を入力してください')
  })

  it('「何時から何時」で受け取る。始まりより早い時刻は、次の日に終わる', () => {
    const values = ['2027-01-11T13:00/17:00', '2027-01-11T22:00/01:00', '2027-01-18T19:00']
    const { options } = parsePollInput(rawInput({ options: values }))
    expect(options.map(({ endsAt }) => endsAt)).toEqual([at('2027-01-11T17:00'), at('2027-01-12T01:00'), null])
    expect(options.map(periodValue)).toEqual(values)
  })

  it('同じ「何時から何時」は1つにまとめる。始まりが同じで終わりが違うものは、片方を捨てずに断る', () => {
    expect(parsePollInput(rawInput({ options: ['2027-01-11T13:00/17:00', '2027-01-11T13:00/17:00'] })).options).toHaveLength(1)
    expect(() => parsePollInput(rawInput({ options: ['2027-01-11T13:00/17:00', '2027-01-11T13:00/16:00'] }))).toThrow('1月11日(月) 13:00 から始まる候補が2つあります。1つにしてください')
    expect(() => parsePollInput(rawInput({ options: ['2027-01-11T13:00', '2027-01-11T13:00/16:00'] }))).toThrow('から始まる候補が2つあります')
  })

  it.each([
    ['2027-01-11T13:00/13:00', '1月11日(月) 13:00 の候補: 終わりが、始まりと同じ時刻になっています'],
    ['2027-01-11T18:00/17:00', '1月11日(月) 18:00 の候補: 終わりが、始まりより前の時刻になっています'],
    ['2027-01-11T13:00/2027-01-11T17:00', '1月11日(月) 13:00 の候補: 終わりの時刻が正しくありません'],
  ])('終わりがおかしい候補（%s）は、どの候補かを出して断る', (value, message) => {
    expect(() => parsePollInput(rawInput({ options: ['2027-01-09T13:00/17:00', value] }))).toThrow(message)
  })

  it('締切は日付だけで受け取り、その日の終わりまで有効にする', () => {
    expect(parsePollInput(rawInput({ deadline: '2027-01-05' })).deadline?.toISOString()).toBe('2027-01-05T23:59:00.000Z')
  })

  it('場所だけ入れたら、地図のリンクを自動で付ける', () => {
    const input = parsePollInput(rawInput({ location: 'スタジオ梅田' }))
    expect(input.locationUrl).toContain('google.com/maps')
    expect(input.locationUrl).toContain(encodeURIComponent('スタジオ梅田'))
  })

  it('候補は50個まで入れられる', () => {
    expect(parsePollInput(rawInput({ options: manyOptions(50) })).options).toHaveLength(50)
  })

  it.each([
    ['題名が空', { title: '  ' }, '題名を入力してください'],
    ['題名が長すぎる', { title: 'あ'.repeat(101) }, '100文字以内'],
    ['種類が不明', { kind: 'party' }, '予定の種類'],
    ['候補が無い', { options: [] }, '候補の日時を1つ以上'],
    ['候補が配列でない', { options: '2027-01-11T19:00' }, '候補の日時を1つ以上'],
    ['候補の日時が読めない', { options: ['来週の月曜'] }, '候補の日時が正しくありません'],
    ['終わりの書き方が違う', { options: ['2027-01-11T13:00〜17:00'] }, '候補の日時が正しくありません'],
    ['終わりが2つある', { options: ['2027-01-11T13:00/17:00/19:00'] }, '終わりの時刻が正しくありません'],
    ['候補が多すぎる', { options: manyOptions(51) }, '50個まで'],
    ['地図の URL が http でない', { locationUrl: 'javascript:alert(1)' }, 'http://'],
    ['締切が読めない', { deadline: 'あした' }, '締切の日付'],
  ])('%s ときはエラー', (_name, over, message) => {
    expect(() => parsePollInput(rawInput(over))).toThrow(ValidationError)
    expect(() => parsePollInput(rawInput(over))).toThrow(message)
  })
})

describe('parsePollInput（保存するとき。過ぎた日時を断る）', () => {
  // 日本時刻 2027-01-11 19:00
  const NOW = jst('2027-01-11T19:00')
  const create = (over: Record<string, unknown>, now = NOW) => parsePollInput(rawInput(over), { now, current: null })
  const saved = { deadline: at('2027-01-05T23:59'), options: [option('a', '2027-01-04T19:00'), option('b', '2027-01-18T19:00')] }
  const update = (over: Record<string, unknown>) => parsePollInput(rawInput({ options: ['2027-01-04T19:00', '2027-01-18T19:00'], ...over }), { now: NOW, current: saved })

  it('作るとき、過ぎた日の締切は断る。今日は通す', () => {
    expect(() => create({ options: ['2027-01-18T19:00'], deadline: '2027-01-10' })).toThrow(new ValidationError('締切に、過ぎた日は選べません'))
    expect(create({ options: ['2027-01-18T19:00'], deadline: '2027-01-11' }).deadline).toEqual(at('2027-01-11T23:59'))
  })

  it('作るとき、始まりが過ぎた候補は断る。きょうの、もう過ぎた時間も断る（ちょうど今は断り、1分先は通す）', () => {
    expect(() => create({ options: ['2027-01-18T19:00', '2027-01-10T19:00'] })).toThrow(new ValidationError('2027年1月10日(日) 19:00 の候補: 過ぎた日時は入れられません'))
    expect(() => create({ options: ['2027-01-11T13:00/17:00'] })).toThrow('2027年1月11日(月) 13:00 の候補: 過ぎた日時は入れられません')
    expect(() => create({ options: ['2027-01-11T19:00'] })).toThrow('過ぎた日時は入れられません')
    expect(create({ options: ['2027-01-11T19:01'] }).options).toHaveLength(1)
    expect(create({ options: ['2027-01-11T19:00'] }, jst('2027-01-11T18:59')).options).toHaveLength(1)
  })

  it('直すとき、変えていない締切と、前からある候補は、過ぎていても通す（終わりだけを変えても通す）', () => {
    expect(update({ title: '題名だけ直す', deadline: '2027-01-05' })).toMatchObject({ title: '題名だけ直す', deadline: saved.deadline })
    expect(update({ options: ['2027-01-04T19:00/21:00', '2027-01-18T19:00'] }).options[0]).toEqual({ startsAt: at('2027-01-04T19:00'), endsAt: at('2027-01-04T21:00') })
  })

  it('直すとき、別の過ぎた日に変えた締切と、足した過ぎた候補は断る。先の日なら足せる', () => {
    expect(() => update({ deadline: '2027-01-06' })).toThrow('締切に、過ぎた日は選べません')
    expect(() => update({ options: ['2027-01-04T19:00', '2027-01-04T20:00', '2027-01-18T19:00'] })).toThrow('2027年1月4日(月) 20:00 の候補: 過ぎた日時は入れられません')
    expect(update({ deadline: '2027-01-15', options: ['2027-01-04T19:00', '2027-01-18T19:00', '2027-01-25T19:00'] })).toMatchObject({ deadline: at('2027-01-15T23:59'), options: { length: 3 } })
  })
})

describe('isBlankComment', () => {
  it('空・空白・幅の無い空白・制御文字だけなら、画面に何も出ない', () => {
    for (const text of ['', ' \n\t', '\u3000', '\u200b', '\u2800', '\u00ad\u200d\ufeff', '\u0001\u007f\u0085', '\ufff9', ' \u200b\u3000']) expect(isBlankComment(text)).toBe(true)
  })

  it('文字・数字・絵文字が1つでもあれば、空ではない', () => {
    for (const text of ['遅れます', ' a ', '0', '🙆', '\u200b行けます\u200b', '👨\u200d👩\u200d👧']) expect(isBlankComment(text)).toBe(false)
  })
})

describe('parseAnswers', () => {
  it('候補ごとの回答とコメントを取り出す', () => {
    expect(parseAnswers({ a: 'yes', b: 'no' }, ['a', 'b'], ' 遅れます ')).toEqual({ answers: { a: 'yes', b: 'no' }, comment: '遅れます' })
  })

  it('知らない値は捨てる', () => {
    const parsed = parseAnswers({ a: 'yes', other: '', b: 'always' }, ['a', 'b'], '')
    expect(parsed.answers).toEqual({ a: 'yes' })
    expect(parsed.comment).toBeNull()
  })

  it('1つも選んでいなければエラー', () => {
    expect(() => parseAnswers({}, ['a'], '')).toThrow('1つ以上の候補に回答してください')
  })

  it('古い画面から、無くなった候補に答えていたら、読み込み直すように伝える', () => {
    expect(() => parseAnswers({ removed: 'yes' }, ['a'], '')).toThrow('候補の日時が変更されました')
    expect(() => parseAnswers({ a: 'no', removed: 'yes' }, ['a'], '')).toThrow('候補の日時が変更されました')
  })

  it('コメントが長すぎればエラー', () => {
    expect(() => parseAnswers({ a: 'yes' }, ['a'], 'あ'.repeat(301))).toThrow('300文字以内')
  })
})

describe('tallyPoll', () => {
  const options = [option('a', '2027-01-11T19:00'), option('b', '2027-01-18T19:00'), option('c', '2027-01-25T19:00')]

  it('候補ごとに ○ △ × を数える（答えていない候補は数えない）', () => {
    const tallies = tallyPoll(options, [{ answers: { a: 'yes', b: 'maybe' } }, { answers: { a: 'yes', b: 'no', c: 'no' } }])
    expect(tallies.map((t) => t.counts)).toEqual([
      { yes: 2, maybe: 0, no: 0 },
      { yes: 0, maybe: 1, no: 1 },
      { yes: 0, maybe: 0, no: 1 },
    ])
  })

  it('○ がいちばん多い候補に印を付ける', () => {
    const tallies = tallyPoll(options, [{ answers: { a: 'yes', b: 'yes' } }, { answers: { a: 'no', b: 'yes' } }])
    expect(tallies.map((t) => t.best)).toEqual([false, true, false])
  })

  it('登録していない人の回答も数える', () => {
    const responses = [{ user: person('u1'), answers: { a: 'yes' as const }, comment: null, updatedAt: at('2027-01-01T00:00') }]
    const [a, b] = tallyPoll(options, allAnswers({ responses, guests: [guest('佐藤', { a: 'yes', b: 'no' })] }))
    expect([a.counts, b.counts]).toEqual([{ yes: 2, maybe: 0, no: 0 }, { yes: 0, maybe: 0, no: 1 }])
  })

  it('○ が同数なら △ が多いほうに印を付ける', () => {
    const tallies = tallyPoll(options, [{ answers: { a: 'yes', b: 'yes' } }, { answers: { a: 'no', b: 'maybe' } }])
    expect(tallies.map((t) => t.best)).toEqual([false, true, false])
  })

  it('完全に同点の候補には、すべて印を付ける', () => {
    const tallies = tallyPoll(options, [{ answers: { a: 'yes', b: 'yes', c: 'no' } }, { answers: { a: 'maybe', b: 'maybe', c: 'no' } }])
    expect(tallies.map((t) => t.best)).toEqual([true, true, false])
  })

  it('1人しか答えていない間は、どれにも印を付けない（その人の ○ が、そのまま「最多」になるだけ）', () => {
    expect(tallyPoll(options, [{ answers: { a: 'yes', b: 'no', c: 'no' } }]).some((t) => t.best)).toBe(false)
  })

  it('回答が無いとき・全員 × のときは、どれにも印を付けない', () => {
    expect(tallyPoll(options, []).some((t) => t.best)).toBe(false)
    const allNo = { answers: { a: 'no', b: 'no', c: 'no' } } as const
    expect(tallyPoll(options, [allNo, allNo]).some((t) => t.best)).toBe(false)
  })
})

describe('groupByDay', () => {
  it('同じ日の候補を、並びを変えずに1つにまとめる', () => {
    const at = (value: string) => ({ startsAt: new Date(`${value}:00.000Z`) })
    const rows = [at('2027-01-09T10:00'), at('2027-01-09T23:59'), at('2027-01-10T00:00')]
    expect(groupByDay(rows, (row) => row.startsAt).map(({ rows }) => rows)).toEqual([[rows[0], rows[1]], [rows[2]]])
  })
})

describe('topOptions', () => {
  const NOW = new Date('2027-01-10T12:00:00.000Z')
  const tally = (id: string, day: string, yes: number, maybe = 0) => ({ option: { id, startsAt: new Date(`${day}T19:00:00.000Z`), endsAt: null }, counts: { yes, maybe, no: 0 }, best: false })
  const ids = (...tallies: ReturnType<typeof tally>[]) => topOptions(tallies, NOW).map(({ option }) => option.id)

  it('○ の多い順、△ の多い順、早い順に並べ、3つまで出す', () => {
    expect(ids(tally('a', '2027-01-11', 2), tally('b', '2027-01-12', 3), tally('c', '2027-01-13', 3, 1), tally('d', '2027-01-14', 3))).toEqual(['c', 'b', 'd'])
  })

  it('○ が無い候補と、過ぎた日は出さない。今日は出す', () => {
    expect(ids(tally('zero', '2027-01-11', 0, 5), tally('past', '2027-01-09', 4), tally('today', '2027-01-10', 1))).toEqual(['today'])
  })
})

describe('defaultChoice（決める画面で、はじめに選んでおく候補）', () => {
  // 日本時刻 2027-01-10 21:00
  const NOW = jst('2027-01-10T21:00')
  const tally = (id: string, day: string, yes: number, maybe = 0) => ({ option: { id, startsAt: at(`${day}T19:00`), endsAt: null }, counts: { yes, maybe, no: 0 }, best: false })
  const pick = (...tallies: ReturnType<typeof tally>[]) => defaultChoice(tallies, NOW)?.option.id ?? null

  it('過ぎた日が最多でも、選ばない。先の日のうち、○ がいちばん多い候補を選ぶ', () => {
    expect(pick(tally('past', '2027-01-09', 5), tally('few', '2027-01-12', 1), tally('many', '2027-01-13', 2))).toBe('many')
  })

  it('今日は選べる（過ぎたとみなすのは、きのうから）', () => {
    expect(pick(tally('yesterday', '2027-01-09', 3), tally('today', '2027-01-10', 3))).toBe('today')
  })

  it('○ が同じなら △ の多いほう、それも同じなら早いほう', () => {
    expect(pick(tally('a', '2027-01-12', 2), tally('b', '2027-01-13', 2, 1), tally('c', '2027-01-14', 2, 1))).toBe('b')
  })

  it('だれも答えていなければ、先のいちばん早い候補。先の候補が無ければ、どれも選ばない', () => {
    expect(pick(tally('past', '2027-01-09', 0), tally('next', '2027-01-12', 0), tally('later', '2027-01-13', 0))).toBe('next')
    expect(pick(tally('past', '2027-01-08', 4), tally('yesterday', '2027-01-09', 1))).toBeNull()
    expect(pick()).toBeNull()
  })
})

describe('unansweredMembers', () => {
  it('回答していないメンバーだけを返す', () => {
    const members = [person('u1'), person('u2'), person('u3')]
    expect(unansweredMembers(members, { responses: [{ user: { id: 'u2' } }], guests: [] }).map((m) => m.id)).toEqual(['u1', 'u3'])
  })

  it('ログインせずに自分の名前で答えた人は、入れない。知らない名前の回答では、だれも減らない', () => {
    const members = [person('u1'), person('u2')]
    expect(unansweredMembers(members, { responses: [], guests: [guest('u2さん'), guest('登録していない人')] }).map((m) => m.id)).toEqual(['u1'])
  })
})

describe('partlyAnswered', () => {
  const options = [option('a', '2027-01-11T19:00'), option('b', '2027-01-18T19:00')]

  it('答えていない候補が残っている人だけを返す', () => {
    const all = { user: person('u1'), answers: { a: 'yes' as const, b: 'no' as const } }
    const some = { user: person('u2'), answers: { a: 'yes' as const } }
    expect(partlyAnswered(options, [all, some], new Date('2027-01-10T03:00:00.000Z'))).toEqual([some])
    // 空いている候補の日が過ぎたら、もう数えない（1月18日のうちは数える）
    expect(partlyAnswered(options, [some], new Date('2027-01-18T14:59:00.000Z'))).toEqual([some])
    expect(partlyAnswered(options, [some], new Date('2027-01-18T15:00:00.000Z'))).toEqual([])
  })
})

describe('waitingNames', () => {
  it('登録していない人は、答えていない候補が残っているときだけ入る', () => {
    const options = [option('a', '2027-01-11T19:00'), option('b', '2027-01-18T19:00')]
    const responses = [{ user: person('u1'), answers: { a: 'yes' as const }, comment: null, updatedAt: at('2027-01-01T00:00') }]
    const guests = [guest('全部答えた人', { a: 'no', b: 'no' }), guest('途中の人', { a: 'yes' })]
    expect(waitingNames({ options, responses, guests }, [person('u1'), person('u2')], at('2027-01-05T00:00'))).toEqual({ unanswered: ['u2さん'], partly: ['u1さん', '途中の人'] })
  })
})

describe('namesToRemind', () => {
  const options = [option('a', '2027-01-11T19:00'), option('b', '2027-01-18T19:00')]
  const at5 = at('2027-01-05T00:00')
  const response = (id: string, answers: Record<string, 'yes' | 'no'>) => ({ user: person(id), answers, comment: null, updatedAt: at('2027-01-01T00:00') })

  it('未回答の人、一部だけ未回答の人の順に並べ、送る本人は入れない', () => {
    const poll = { options, responses: [response('u1', { a: 'yes' }), response('u3', { a: 'yes', b: 'no' })], guests: [guest('途中の人', { a: 'yes' })] }
    const members = [person('u1'), person('u2'), person('u3'), person('u4')]
    // 送る人が全部答えていれば、まだの人は全員入る
    expect(namesToRemind(poll, members, at5, 'u3')).toEqual(['u2さん', 'u4さん', 'u1さん', '途中の人'])
    // 未回答の本人
    expect(namesToRemind(poll, members, at5, 'u2')).toEqual(['u4さん', 'u1さん', '途中の人'])
    // あとから足された候補だけ答えていない本人
    expect(namesToRemind(poll, members, at5, 'u1')).toEqual(['u2さん', 'u4さん', '途中の人'])
  })

  it('本人が、ログインせずに自分の名前で答えた回答も、本人の分として外す。同じ名前でない人の回答は残す', () => {
    const poll = { options, responses: [], guests: [guest('u1さん', { a: 'yes' }), guest('途中の人', { a: 'yes' })] }
    expect(namesToRemind(poll, [person('u1'), person('u2')], at5, 'u1')).toEqual(['u2さん', '途中の人'])
    expect(namesToRemind(poll, [person('u1'), person('u2')], at5, 'u2')).toEqual(['u1さん', '途中の人'])
  })

  it('本人しか残っていなければ、空になる', () => {
    expect(namesToRemind({ options, responses: [response('u2', { a: 'yes', b: 'yes' })], guests: [] }, [person('u1'), person('u2')], at5, 'u1')).toEqual([])
  })
})

describe('answersFrom', () => {
  it('候補ごとの値だけを取り出す', () => {
    const data = new FormData()
    data.append('name', '佐藤')
    data.append('answer:a', 'yes')
    data.append('answer:b', 'no')
    data.append('comment', '答え')
    expect(answersFrom(data)).toEqual({ a: 'yes', b: 'no' })
  })
})

describe('canManagePoll', () => {
  const poll = { createdBy: person('u1') }

  it('作った本人は管理できる', () => {
    expect(canManagePoll({ id: 'u1', role: 'member' }, poll)).toBe(true)
  })

  it('ほかのメンバーは管理できない', () => {
    expect(canManagePoll({ id: 'u2', role: 'member' }, poll)).toBe(false)
  })

  it.each(['admin', 'site_admin'])('%s は誰の日程調整でも管理できる', (role) => {
    expect(canManagePoll({ id: 'u9', role }, poll)).toBe(true)
  })

  it('作った人が退会していても、管理者は管理できる（メンバーはできない）', () => {
    expect(canManagePoll({ id: 'u9', role: 'admin' }, { createdBy: null })).toBe(true)
    expect(canManagePoll({ id: 'u9', role: 'member' }, { createdBy: null })).toBe(false)
  })
})

describe('attendanceFromAnswers', () => {
  it('確定した候補への回答を、そのまま出欠にする', () => {
    const responses: { user: ReturnType<typeof person>; answers: Record<string, 'yes' | 'maybe' | 'no'> }[] = [
      { user: person('u1'), answers: { a: 'yes', b: 'no' } },
      { user: person('u2'), answers: { a: 'maybe' } },
      { user: person('u3'), answers: { a: 'no' } },
    ]
    expect(attendanceFromAnswers({ responses, guests: [] }, [], 'a')).toEqual([
      { userId: 'u1', status: 'yes' },
      { userId: 'u2', status: 'maybe' },
      { userId: 'u3', status: 'no' },
    ])
  })

  it('その候補に答えていない人は、出欠に入れない（未回答のままにする）', () => {
    const responses = [{ user: person('u1'), answers: { b: 'yes' as const } }]
    expect(attendanceFromAnswers({ responses, guests: [] }, [], 'a')).toEqual([])
  })

  it('ログインせずに自分の名前で答えたメンバーも入れる。登録していない人は入れない', () => {
    const guests = [guest('u1さん', { a: 'yes' }), guest('u2さん', { b: 'yes' }), guest('登録していない人', { a: 'yes' })]
    expect(attendanceFromAnswers({ responses: [], guests }, [person('u1'), person('u2')], 'a')).toEqual([{ userId: 'u1', status: 'yes' }])
  })
})

describe('決まった日程調整を、予定のいまの内容に合わせる', () => {
  const chosen = { startsAt: at('2027-01-16T13:00'), endsAt: at('2027-01-16T17:00') }
  const decided = { title: '1月の合わせ', decided: chosen, schedule: { kind: 'activity' as const, id: 's1' }, scheduleDeleted: false }
  const plan = { title: '合わせ（決定版）', date: at('2027-01-17T14:00'), endsAt: null, location: 'スタジオ難波', locationUrl: 'https://maps.example/namba', afterParty: false }
  const detail = { ...decided, location: 'スタジオ梅田', locationUrl: 'https://maps.example/umeda', afterParty: true } as PollDetail

  it('一覧: 題名と日時を、予定のものにする', () => {
    expect(followScheduleInList(decided, plan)).toEqual({ ...decided, title: '合わせ（決定版）', decided: { startsAt: at('2027-01-17T14:00'), endsAt: null } })
  })

  it('個別ページ: 場所・地図・懇親会も、予定のものにする（場所を消した予定なら、場所なし）', () => {
    expect(followSchedule(detail, plan)).toEqual({ ...detail, title: '合わせ（決定版）', decided: { startsAt: at('2027-01-17T14:00'), endsAt: null }, location: 'スタジオ難波', locationUrl: 'https://maps.example/namba', afterParty: false })
    expect(followSchedule(detail, { ...plan, location: null, locationUrl: null, afterParty: null })).toMatchObject({ location: null, locationUrl: null, afterParty: null })
  })

  it('予定の日時が未定に直されていたら、選んだ候補の日時のままにする', () => {
    expect(followScheduleInList(decided, { ...plan, date: null }).decided).toEqual(chosen)
  })

  it('予定が削除されていたら、日程調整に残っている内容のまま、予定へのリンクを外す', () => {
    expect(followScheduleInList(decided, null)).toEqual({ ...decided, schedule: null, scheduleDeleted: true })
    expect(followSchedule(detail, null)).toEqual({ ...detail, schedule: null, scheduleDeleted: true })
  })

  it('決まっていなければ、何も変えない', () => {
    const open = { ...decided, decided: null, schedule: null }
    expect(followScheduleInList(open, plan)).toBe(open)
    expect(followSchedule({ ...detail, decided: null, schedule: null }, plan)).toMatchObject({ title: '1月の合わせ', location: 'スタジオ梅田', afterParty: true })
  })
})

describe('isPastDeadline', () => {
  const deadline = at('2027-01-05T23:59')

  // 現在時刻は「本来の時刻」で渡す（日本時刻で書く）
  it('締切の日のうちは、過ぎていない', () => {
    expect(isPastDeadline(deadline, jst('2027-01-05T15:00'))).toBe(false)
    expect(isPastDeadline(deadline, jst('2027-01-05T23:59'))).toBe(false)
  })

  it('日本時刻で翌日になったら過ぎている', () => {
    expect(isPastDeadline(deadline, jst('2027-01-06T00:00'))).toBe(true)
  })

  it('締切なしは、過ぎない', () => {
    expect(isPastDeadline(null, jst('2030-01-01T00:00'))).toBe(false)
  })
})

describe('toPollStatus', () => {
  it('知らない値は受付中として扱う', () => {
    expect(toPollStatus('decided')).toBe('decided')
    expect(toPollStatus('canceled')).toBe('canceled')
    expect(toPollStatus('???')).toBe('open')
    expect(toPollStatus(null)).toBe('open')
  })
})

describe('文面', () => {
  const poll = {
    title: '1月の練習',
    description: '新曲を合わせます',
    location: 'スタジオ梅田',
    afterParty: null,
    deadline: at('2027-01-05T23:59'),
    options: [option('a', '2027-01-11T19:00'), option('b', '2027-01-18T19:00')],
  }

  it('回答のお願いには、候補・締切・URL が入る', () => {
    const text = buildPollCopyText(poll, 'https://example.com/polls/p1')
    expect(text).toContain('【日程調整】1月の練習')
    expect(text).toContain('・1月11日(月) 19:00')
    expect(text).toContain('・1月18日(月) 19:00')
    expect(text).toContain('■ 締切: 1月5日(火)')
    expect(text).toContain('■ 場所: スタジオ梅田')
    expect(text.endsWith('https://example.com/polls/p1')).toBe(true)
  })

  it('締切・場所・説明が無ければ、その行を出さない', () => {
    const text = buildPollCopyText({ ...poll, description: null, location: null, deadline: null }, 'https://example.com/polls/p1')
    expect(text).not.toContain('締切')
    expect(text).not.toContain('場所')
  })

  it('懇親会は、決まっているときだけ書く', () => {
    const party = (afterParty: boolean | null) => buildPollCopyText({ ...poll, afterParty }, 'https://example.com/polls/p1')
    expect(party(true)).toContain('\n■ 懇親会: あり\n')
    expect(party(false)).toContain('\n■ 懇親会: なし\n')
    expect(party(null)).not.toContain('懇親会')
  })

  it('催促には、まだ答えていない人の名前が入る', () => {
    const text = buildReminderText(poll, ['佐藤', '鈴木'], 'https://example.com/polls/p1')
    expect(text).toContain('佐藤さん、鈴木さん')
    expect(text).toContain('締切: 1月5日(火)')
    expect(text.endsWith('\nhttps://example.com/polls/p1')).toBe(true)
  })
})
