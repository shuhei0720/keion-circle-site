import { parseWallClock } from '@/lib/wallclock'
import type { ScheduleDetail } from '@/features/schedule/schedule.types'
import { EMPTY_REPORT, buildReportDraft, dropEmptyHeadings, replacePeople, reportRows, reportTemplate, type ReportParts } from '../report-template.logic'

const RULE = '━'.repeat(16)
const parts: ReportParts = {
  kind: 'activity',
  date: '2026年12月20日(日) 13:00',
  place: 'スタジオ（梅田）',
  people: ['けんた', 'さくら'],
  songs: [{ title: '朝焼けドライブ' }, { title: 'スタートライン' }],
  story: '通しで3回合わせました。',
}

describe('reportTemplate', () => {
  it('見出しの下に、日時・場所・参加した人・曲・当日の様子を並べる', () => {
    expect(reportTemplate(parts)).toBe(
      `📅 日時\n  2026年12月20日(日) 13:00\n\n📍 場所\n  スタジオ（梅田）\n\n👥 参加メンバー\n  けんた / さくら\n\n🎵 練習した曲\n  1. 朝焼けドライブ\n  2. スタートライン\n\n${RULE}\n📝 当日の様子\n\n通しで3回合わせました。`,
    )
  })

  it('ライブは「演奏した曲」にして、曲名の下に担当を並べる。決まっていない担当は書かない', () => {
    const songs: ReportParts['songs'] = [
      { title: '雨あがりの街', parts: [{ instrument: 'vocal', player: 'さくら' }, { instrument: 'keyboard', player: '' }, { instrument: 'drums', player: 'そうた' }] },
      { title: '放課後メロディ', parts: [{ instrument: 'vocal', player: '' }] },
    ]
    expect(reportTemplate({ ...parts, kind: 'event', songs })).toContain('🎵 演奏した曲\n  1. 雨あがりの街\n     🎤\u00a0さくら / 🥁\u00a0そうた\n  2. 放課後メロディ\n\n')
  })

  it('中身が無ければ、見出しだけにする。もとの予定が無ければ「曲」にする', () => {
    expect(reportTemplate(EMPTY_REPORT)).toBe(`📅 日時\n\n\n📍 場所\n\n\n👥 参加メンバー\n\n\n🎵 曲\n\n\n${RULE}\n📝 当日の様子\n\n`)
  })
})

describe('buildReportDraft', () => {
  const person = (id: string, name: string | null) => ({ id, name, avatarUrl: null })
  const schedule: ScheduleDetail = {
    version: '2026-12-01T00:00:00.000Z',
    kind: 'activity', id: 's1', title: '定期練習', date: parseWallClock('2026-12-23T19:00'), location: 'スタジオ（梅田）', locationUrl: 'https://maps.example.com/1',
    counts: { yes: 2, maybe: 1, no: 1 }, myStatus: null, myAnsweredAt: null, commentCount: 0, reportPostId: null, draftPostId: null,
    content: '年内最後の練習です。', songs: [], comments: [], createdBy: null,
    attendees: [
      { user: person('u1', '佐藤 健'), status: 'yes' },
      { user: person('u2', '鈴木 美咲'), status: 'maybe' },
      { user: person('u3', '高橋 翔'), status: 'no' },
      { user: person('u4', null), status: 'yes' },
    ],
  }

  it('予定の日時・場所と、「参加」の人が入る（未定・不参加は含めない）。日時は保存された数字のまま', () => {
    const draft = buildReportDraft(schedule)
    expect(draft.participantIds).toEqual(['u1', 'u4'])
    expect(draft.parts).toEqual({ kind: 'activity', date: '2026年12月23日(水) 19:00', place: 'スタジオ（梅田）', people: ['佐藤 健', expect.any(String)], songs: [], story: '' })
  })

  it('予定の内容（開催前の案内）と地図の URL は入れない', () => {
    expect(reportTemplate(buildReportDraft(schedule).parts)).not.toMatch(/年内最後|maps\.example/)
  })

  it('ライブは課題曲と担当を入れる', () => {
    const songs = [{ title: '課題曲A', sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'vocal' as const, player: '渡辺' }] }]
    expect(reportTemplate(buildReportDraft({ ...schedule, kind: 'event', songs }).parts)).toContain('🎵 演奏した曲\n  1. 課題曲A\n     🎤\u00a0渡辺')
  })

  it('日付も場所も無い予定でも作れる', () => {
    const draft = buildReportDraft({ ...schedule, date: null, location: null })
    expect(draft.title).toBe('定期練習 活動報告')
    expect(draft.parts).toMatchObject({ date: '', place: '' })
  })

  it.each([
    ['定期練習', '12月23日 定期練習 活動報告'],
    ['12月練習', '12月練習 活動報告'],
    ['１２月練習', '１２月練習 活動報告'],
    ['12/23 練習', '12/23 練習 活動報告'],
    ['第2回練習', '12月23日 第2回練習 活動報告'],
    ['1月ライブに向けた練習', '12月23日 1月ライブに向けた練習 活動報告'],
    ['2月練習', '12月23日 2月練習 活動報告'],
    ['12月練習 活動報告', '12月練習 活動報告'],
    ['練習の活動報告', '12月23日 練習の活動報告'],
  ])('題名「%s」→「%s」（月と「活動報告」を重ねない）', (title, expected) => {
    expect(buildReportDraft({ ...schedule, title }).title).toBe(expected)
  })

  it('題名の無い課題曲（動画の URL だけ）は入れない', () => {
    const songs = ['', '課題曲A'].map((title) => ({ title, sheetUrl: '', youtubeUrl: 'https://youtu.be/a', parts: [] }))
    expect(reportTemplate(buildReportDraft({ ...schedule, kind: 'event', songs }).parts)).toContain('🎵 演奏した曲\n  1. 課題曲A\n\n')
  })

  it('題名が長くても、絵文字の途中で切らない', () => {
    expect(buildReportDraft({ ...schedule, date: null, title: `${'あ'.repeat(99)}🎸` }).title).toBe('あ'.repeat(99))
  })
})

describe('dropEmptyHeadings', () => {
  it('中身のある見出しは、そのまま残す', () => {
    expect(dropEmptyHeadings(reportTemplate(parts))).toBe(reportTemplate(parts))
  })

  it('中身の無い見出しと、いらなくなった区切り線を消す', () => {
    expect(dropEmptyHeadings(reportTemplate({ ...parts, place: '', songs: [], story: '' }))).toBe('📅 日時\n  2026年12月20日(日) 13:00\n\n👥 参加メンバー\n  けんた / さくら')
    expect(dropEmptyHeadings(reportTemplate(EMPTY_REPORT))).toBe('')
  })

  it('当日の様子だけ書いたときは、その見出しと区切り線を残す', () => {
    expect(dropEmptyHeadings(reportTemplate({ ...EMPTY_REPORT, story: '合わせました。' }))).toBe(`${RULE}\n📝 当日の様子\n\n合わせました。`)
  })

  it('自分で足した見出しの上に残った、空の見出しも消す', () => {
    expect(dropEmptyHeadings('🎵 曲\n\n\n🍻 打ち上げ\n焼肉')).toBe('🍻 打ち上げ\n焼肉')
    // すぐ下の行や、記号で始まる行が続くとき・1行だけのときは、曲や人の並びとみる
    for (const text of ['🎵 曲\n\n♪ 朝焼け\n♪ スタート', '👥 参加メンバー\n\n🎤 さくら\n🎸 けんた\n\n楽しかった', '🎵 曲\n\n■ 朝焼け', `🎵 曲\n\n■ 朝焼け\n${RULE}\n📝 当日の様子\n合わせました。`]) expect(dropEmptyHeadings(text)).toBe(text)
    expect(dropEmptyHeadings('🎵 曲\n🎸 のソロ曲')).toBe('🎵 曲\n🎸 のソロ曲')
  })

  it('「当日の様子」を線や小見出しで飾っても、見出しは残る', () => {
    for (const text of [`📝 当日の様子\n${RULE}\n合わせました。`, '📝 当日の様子\n\n✨ よかった所\n音がそろった']) expect(dropEmptyHeadings(text)).toBe(text)
    // 空いた行をはさんで線が来ていれば、書かなかったとみる
    expect(dropEmptyHeadings(`📝 当日の様子\n\n\n${RULE}\n💭 そのほか\n忘れ物がありました`)).toBe(`${RULE}\n💭 そのほか\n忘れ物がありました`)
  })

  it('前からの報告の、長さの違う線も、線として扱う', () => {
    const old = '━'.repeat(19)
    expect(dropEmptyHeadings(`📍 場所\n\n${old}\n📝 当日の様子\n\n合わせました。\n\n${old}\n`)).toBe(`${old}\n📝 当日の様子\n\n合わせました。`)
    expect(reportRows(`${old}\n📝 当日の様子\n\n合わせました。`)).toEqual([{ label: '当日の様子', value: '合わせました。' }])
  })

  it('ひな形に無い見出しと、書いた文は消さない', () => {
    const own = `✨ 成果\n\n${RULE}\n💭 次回に向けて\n\n📅 日時\n今日\n\n\n\n終わり`
    expect(dropEmptyHeadings(own)).toBe(own)
    expect(dropEmptyHeadings('📝 当日の様子\n✨ よかった所\n音がそろった')).toBe('📝 当日の様子\n✨ よかった所\n音がそろった')
    expect(dropEmptyHeadings('')).toBe('')
  })
})

describe('reportRows', () => {
  it('見出しごとに、短い行にする。中身の無い見出しと区切り線は出さない', () => {
    expect(reportRows(reportTemplate({ ...parts, place: '' }))).toEqual([
      { label: '日時', value: '2026年12月20日(日) 13:00' },
      { label: '参加メンバー', value: 'けんた / さくら' },
      { label: '練習した曲', value: '1. 朝焼けドライブ\n2. スタートライン' },
      { label: '当日の様子', value: '通しで3回合わせました。' },
    ])
  })

  it('見出しの無い文は「本文」にして、何も落とさない。空なら（なし）', () => {
    expect(reportRows('自由に書いた文\n\n✨ 成果\nそろった\n📍 場所\n  梅田')).toEqual([{ label: '本文', value: '自由に書いた文\n\n✨ 成果\nそろった' }, { label: '場所', value: '梅田' }])
    expect(reportRows('')).toEqual([{ label: '本文', value: '（なし）' }])
  })
})

describe('replacePeople', () => {
  const body = (people: string[]) => reportTemplate({ ...parts, people })

  it('足した人と外した人を、本文の名前に合わせる', () => {
    expect(replacePeople(body(['けんた', 'さくら']), ['けんた', 'さくら'], ['けんた', 'さくら', 'りく'])).toBe(body(['けんた', 'さくら', 'りく']))
    expect(replacePeople(body(['けんた', 'さくら']), ['けんた', 'さくら'], ['さくら'])).toBe(body(['さくら']))
    expect(replacePeople(body(['けんた']), ['けんた'], [])).toBe(body([]))
    expect(replacePeople(body([]), [], ['けんた'])).toBe(body(['けんた']))
  })

  it('同じ名前の人は、人数を合わせる', () => {
    expect(replacePeople(body(['けんた', 'けんた']), ['けんた', 'けんた'], ['けんた'])).toBe(body(['けんた']))
    expect(replacePeople(body(['けんた']), ['けんた'], ['けんた', 'けんた'])).toBe(body(['けんた', 'けんた']))
  })

  it('手で足した人は残す。先に手で書いた人を選んでも、2回は書かない', () => {
    expect(replacePeople(body(['けんた', '見学の人']), ['けんた'], ['けんた', 'さくら'])).toBe(body(['けんた', '見学の人', 'さくら']))
    expect(replacePeople(body(['けんた', '見学の人']), ['けんた'], [])).toBe(body(['見学の人']))
    expect(replacePeople(body(['見学の人']), [], ['さくら'])).toBe(body(['見学の人', 'さくら']))
    expect(replacePeople(body(['さくら']), [], ['さくら'])).toBe(body(['さくら']))
  })

  it.each(['けんた・さくら', 'けんた,さくら', 'けんた/さくら', 'けんた／さくら', 'さくら＆けんた', 'けんた　さくら', 'けんた(Gt)', 'けんた（途中から）', 'けんたさん', '見学の人 / けんたくん'])('選んだ人が別の書き方で入っていれば触らない: %s', (line) => {
    expect(replacePeople(body([line]), [], ['けんた'])).toBeNull()
  })

  it('名前の一部が同じだけの人は、別の人として残す', () => {
    expect(replacePeople(body(['さくらの友だち', '小けんた']), [], ['さくら', 'けんた'])).toBe(body(['さくらの友だち', '小けんた', 'さくら', 'けんた']))
  })

  it('顔ぶれが同じなら何も変えない。名前のすぐ下に次の見出しがあっても合わせる', () => {
    expect(replacePeople('👥 参加メンバー\nけんた / さくら', ['けんた', 'さくら'], ['さくら', 'けんた'])).toBe('👥 参加メンバー\nけんた / さくら')
    expect(replacePeople('👥 参加メンバー\n  けんた\n🎵 曲\n  1. 朝焼け', ['けんた'], ['さくら'])).toBe('👥 参加メンバー\n  さくら\n🎵 曲\n  1. 朝焼け')
  })

  it('書き方を変えてあれば触らない', () => {
    expect(replacePeople(body(['さくら']), ['けんた', 'さくら'], ['けんた'])).toBeNull()
    expect(replacePeople('👥 参加メンバー\n  けんたさん、さくらさん', [], ['けんた'])).toBeNull()
    expect(replacePeople('👥 参加メンバー\nけんた\nさくら', ['けんた'], [])).toBeNull()
    expect(replacePeople('👥 参加メンバー\n\nけんた (Gt)', [], ['けんた'])).toBeNull()
    expect(replacePeople('みんなで合わせました', ['けんた'], [])).toBeNull()
    // 名前の行を消して、次の見出しがすぐ下に来ている
    expect(replacePeople('👥 参加メンバー\n🎵 練習した曲\n\n', [], ['けんた'])).toBeNull()
  })

  it('見出しが本文の最後でも足せる', () => {
    expect(replacePeople('👥 参加メンバー', [], ['けんた'])).toBe('👥 参加メンバー\n  けんた')
  })
})
