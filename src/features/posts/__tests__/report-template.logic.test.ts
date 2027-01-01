import { parseWallClock } from '@/lib/wallclock'
import type { ScheduleDetail } from '@/features/schedule/schedule.types'
import { EMPTY_REPORT, buildReportDraft, dropEmptyHeadings, listsAllPeople, lostLines, replacePeople, reportRows, reportTemplate, screenLines, type ReportParts } from '../report-template.logic'

const parts: ReportParts = {
  kind: 'activity',
  date: '2026年12月20日(日) 13:00',
  place: 'スタジオ（梅田）',
  people: ['けんた', 'さくら'],
  songs: [{ title: '朝焼けドライブ' }, { title: 'スタートライン' }],
  story: '通しで3回合わせました。',
  next: 'テンポを戻します。',
}

describe('reportTemplate', () => {
  it('日時と場所は1行ずつ、参加した人・曲・当日の様子・次回に向けては見出しの下に並べる', () => {
    expect(reportTemplate(parts)).toBe(
      '📅 日時: 2026年12月20日(日) 13:00\n📍 場所: スタジオ（梅田）\n👥 参加メンバー\n  けんた　さくら\n🎵 練習した曲\n1. 朝焼けドライブ\n2. スタートライン\n\n📝 当日の様子\n通しで3回合わせました。\n\n💭 次回に向けて\nテンポを戻します。',
    )
  })

  it('ライブは「演奏した曲」にして、曲名の下に担当を並べる。決まっていない担当は書かない', () => {
    const songs: ReportParts['songs'] = [
      { title: '雨あがりの街', parts: [{ instrument: 'vocal', player: 'さくら' }, { instrument: 'keyboard', player: '' }, { instrument: 'drums', player: 'そうた' }] },
      { title: '放課後メロディ', parts: [{ instrument: 'vocal', player: '' }] },
    ]
    expect(reportTemplate({ ...parts, kind: 'event', songs })).toContain('🎵 演奏した曲\n1. 雨あがりの街\n  🎤\u00a0さくら　🥁\u00a0そうた\n2. 放課後メロディ\n\n📝')
  })

  it('フルネームは姓と名をつめ、名前の途中で折り返さないように行を分ける', () => {
    const people = ['佐々木 健太', '鈴木　さくら', '高橋 みなみ', '田中 颯太', 'Ken  Smith', '伊藤 はな']
    const songs: ReportParts['songs'] = [{ title: '雨あがりの街', parts: [{ instrument: 'vocal', player: '鈴木 さくら' }, { instrument: 'keyboard', player: '伊藤 はな' }, { instrument: 'drums', player: '田中 颯太' }] }]
    const text = reportTemplate({ ...parts, kind: 'event', people, songs })
    expect(text).toContain('👥 参加メンバー\n  佐々木健太　鈴木さくら　高橋みなみ\n  田中颯太　Ken Smith　伊藤はな\n🎵')
    expect(text).toContain('1. 雨あがりの街\n  🎤\u00a0鈴木さくら　🎹\u00a0伊藤はな\n  🥁\u00a0田中颯太\n\n📝')
  })

  it('1行にちょうど入る人までを並べる。1人で入りきらない名前は、その人だけの行にする', () => {
    // 1行は全角18文字まで。英字は半分ほどに数える
    const [eight, fits, over] = ['あ'.repeat(8), `${'い'.repeat(7)}ab`, `${'い'.repeat(7)}abc`]
    expect(reportTemplate({ ...parts, people: [eight, fits] })).toContain(`\n  ${eight}　${fits}\n`)
    expect(reportTemplate({ ...parts, people: [eight, over] })).toContain(`\n  ${eight}\n  ${over}\n`)
    expect(reportTemplate({ ...parts, people: ['あ'.repeat(30), 'けんた'] })).toContain(`\n  ${'あ'.repeat(30)}\n  けんた\n`)
  })

  it('中身が無ければ、見出しだけにする。もとの予定が無ければ「曲」にする', () => {
    expect(reportTemplate(EMPTY_REPORT)).toBe('📅 日時: \n📍 場所: \n👥 参加メンバー\n\n🎵 曲\n\n\n📝 当日の様子\n\n\n💭 次回に向けて\n')
  })
})

describe('buildReportDraft', () => {
  const person = (id: string, name: string | null) => ({ id, name, avatarUrl: null })
  const schedule: ScheduleDetail = {
    version: '2026-12-01T00:00:00.000Z',
    kind: 'activity', id: 's1', title: '定期練習', date: parseWallClock('2026-12-23T19:00'), endsAt: null, afterParty: null, location: 'スタジオ（梅田）', locationUrl: 'https://maps.example.com/1',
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
    expect(draft.parts).toEqual({ kind: 'activity', date: '2026年12月23日(水) 19:00', place: 'スタジオ（梅田）', people: ['佐藤 健', expect.any(String)], songs: [], story: '', next: '' })
  })

  it('予定の内容（開催前の案内）と地図の URL は入れない', () => {
    expect(reportTemplate(buildReportDraft(schedule).parts)).not.toMatch(/年内最後|maps\.example/)
  })

  it('ライブは課題曲と担当を入れる', () => {
    const songs = [{ title: '課題曲A', sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'vocal' as const, player: '渡辺' }] }]
    expect(reportTemplate(buildReportDraft({ ...schedule, kind: 'event', songs }).parts)).toContain('🎵 演奏した曲\n1. 課題曲A\n  🎤\u00a0渡辺')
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
    expect(reportTemplate(buildReportDraft({ ...schedule, kind: 'event', songs }).parts)).toContain('🎵 演奏した曲\n1. 課題曲A\n\n📝')
  })

  it('題名が長くても、絵文字の途中で切らない', () => {
    expect(buildReportDraft({ ...schedule, date: null, title: `${'あ'.repeat(99)}🎸` }).title).toBe('あ'.repeat(99))
  })
})

describe('dropEmptyHeadings', () => {
  it('見出しのあとに空白が何万個続いても、時間を使わない', () => {
    // 行の途中に行の区切りの文字（U+2028）があると、見出しにならない。空白の1つ1つから読み直すと、長さの2乗の時間がかかる（この長さで数十秒）
    const line = `📅 日時:${' '.repeat(100_000)}a\u2028b`
    const started = Date.now()
    expect(dropEmptyHeadings(line)).toBe(line)
    const filled = `📅 日時:${' '.repeat(100_000)}12月20日`
    expect(dropEmptyHeadings(filled)).toBe(filled)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('中身のある見出しは、そのまま残す', () => {
    expect(dropEmptyHeadings(reportTemplate(parts))).toBe(reportTemplate(parts))
  })

  it('中身の無い見出しを消す', () => {
    expect(dropEmptyHeadings(reportTemplate({ ...parts, place: '', songs: [], story: '', next: '' }))).toBe('📅 日時: 2026年12月20日(日) 13:00\n👥 参加メンバー\n  けんた　さくら')
    expect(dropEmptyHeadings(reportTemplate({ ...parts, date: '', people: [], songs: [], next: '' }))).toBe('📍 場所: スタジオ（梅田）\n\n📝 当日の様子\n通しで3回合わせました。')
    // 残った行の間は、空いた行が続かない
    expect(dropEmptyHeadings(reportTemplate({ ...parts, songs: [], next: '' }))).toBe('📅 日時: 2026年12月20日(日) 13:00\n📍 場所: スタジオ（梅田）\n👥 参加メンバー\n  けんた　さくら\n\n📝 当日の様子\n通しで3回合わせました。')
    expect(dropEmptyHeadings(reportTemplate({ ...parts, people: [], story: '' }))).toBe('📅 日時: 2026年12月20日(日) 13:00\n📍 場所: スタジオ（梅田）\n🎵 練習した曲\n1. 朝焼けドライブ\n2. スタートライン\n\n💭 次回に向けて\nテンポを戻します。')
    expect(dropEmptyHeadings(reportTemplate({ ...EMPTY_REPORT, date: '12月20日', story: '合わせました。' }))).toBe('📅 日時: 12月20日\n\n📝 当日の様子\n合わせました。')
    // 書いた文の中の空いた行は、そのまま
    expect(dropEmptyHeadings(reportTemplate({ ...EMPTY_REPORT, story: '1曲目\n\n\n2曲目' }))).toBe('📝 当日の様子\n1曲目\n\n\n2曲目')
    expect(dropEmptyHeadings(reportTemplate(EMPTY_REPORT))).toBe('')
  })

  it('日時や場所を、見出しの次の行に書いたときや、全角の「：」のときも残す', () => {
    for (const text of ['📅 日時: \n  12月20日\n📍 場所: \n  梅田', '📅 日時：12月20日\n📍 場所：梅田']) expect(dropEmptyHeadings(text)).toBe(text)
    expect(dropEmptyHeadings('📅 日時：\n📍 場所: 梅田')).toBe('📍 場所: 梅田')
  })

  it('当日の様子だけ・次回に向けてだけ書いたときは、その見出しを残す', () => {
    expect(dropEmptyHeadings(reportTemplate({ ...EMPTY_REPORT, story: '合わせました。' }))).toBe('📝 当日の様子\n合わせました。')
    expect(dropEmptyHeadings(reportTemplate({ ...EMPTY_REPORT, next: 'テンポを戻します。' }))).toBe('💭 次回に向けて\nテンポを戻します。')
  })

  it('「当日の様子」「次回に向けて」のすぐ下に、日時や場所を書いても、見出しは残る', () => {
    for (const text of ['💭 次回に向けて\n📅 日時: 1月10日(日) 13:00\n📍 場所: 難波', '📝 当日の様子\n📍 場所: 急に変更になりました\n楽しかった', '💭 次回に向けて\n📅 日時\n1月10日', '💭 次回に向けて\n📅 日時:\n1月10日(日)\n📍 場所:\n難波']) expect(dropEmptyHeadings(text)).toBe(text)
    expect(dropEmptyHeadings('📝 当日の様子\n📅 日時: \n📍 場所: 難波')).toBe('📝 当日の様子\n📍 場所: 難波')
  })

  it('自分で足した見出しの上に残った、空の見出しも消す', () => {
    expect(dropEmptyHeadings('🎵 曲\n\n\n🍻 打ち上げ\n焼肉')).toBe('🍻 打ち上げ\n焼肉')
    // すぐ下の行や、記号で始まる行が続くとき・1行だけのときは、曲や人の並びとみる
    for (const text of ['🎵 曲\n\n♪ 朝焼け\n♪ スタート', '👥 参加メンバー\n\n🎤 さくら\n🎸 けんた\n\n楽しかった', '🎵 曲\n\n■ 朝焼け', '🎵 曲\n\n■ 朝焼け\n📝 当日の様子\n合わせました。']) expect(dropEmptyHeadings(text)).toBe(text)
    expect(dropEmptyHeadings('🎵 曲\n🎸 のソロ曲')).toBe('🎵 曲\n🎸 のソロ曲')
  })

  it('「当日の様子」を線や小見出しで飾っても、見出しは残る', () => {
    for (const text of ['📝 当日の様子\n━━━━━\n合わせました。', '📝 当日の様子\n\n✨ よかった所\n音がそろった']) expect(dropEmptyHeadings(text)).toBe(text)
  })

  it('前の報告の「次回に向けて」が空なら、すぐ上の区切り線も消す。中身があれば、線も残す', () => {
    const old = '📝 活動内容\n\n合わせました。\n\n━━━━━\n💭 次回に向けて\n\n'
    expect(dropEmptyHeadings(old)).toBe('📝 活動内容\n\n合わせました。')
    expect(dropEmptyHeadings(`${old}テンポ`)).toBe(`${old}テンポ`)
  })

  it('ひな形に無い見出しと、書いた文は消さない', () => {
    const own = '✨ 成果\n\n━━━━━\n💭 反省点\n\n📅 日時\n今日\n\n\n\n終わり'
    expect(dropEmptyHeadings(own)).toBe(own)
    expect(dropEmptyHeadings('📝 当日の様子\n✨ よかった所\n音がそろった')).toBe('📝 当日の様子\n✨ よかった所\n音がそろった')
    expect(dropEmptyHeadings('')).toBe('')
  })
})

describe('reportRows', () => {
  it('見出しごとに、短い行にする。中身の無い見出しと区切り線は出さない', () => {
    expect(reportRows(reportTemplate({ ...parts, place: '' }))).toEqual([
      { label: '日時', value: '2026年12月20日(日) 13:00' },
      { label: '参加メンバー', value: 'けんた、さくら', names: true },
      { label: '練習した曲', value: '1. 朝焼けドライブ\n2. スタートライン', names: true },
      { label: '当日の様子', value: '通しで3回合わせました。' },
      { label: '次回に向けて', value: 'テンポを戻します。' },
    ])
  })

  it('何行かに分かれた参加メンバーは、1つの並びにする', () => {
    const people = ['佐々木 健太', '鈴木 さくら', '高橋 みなみ', '田中 颯太']
    expect(reportRows(reportTemplate({ ...EMPTY_REPORT, people }))).toEqual([{ label: '参加メンバー', value: '佐々木健太、鈴木さくら、高橋みなみ、田中颯太', names: true }])
  })

  it('見出しの無い文は「本文」にして、何も落とさない。空なら（なし）', () => {
    expect(reportRows('自由に書いた文\n\n✨ 成果\nそろった\n📍 場所\n  梅田')).toEqual([{ label: '本文', value: '自由に書いた文\n\n✨ 成果\nそろった' }, { label: '場所', value: '梅田' }])
    // 日時と場所は、次の行に書いてあっても同じ
    expect(reportRows('📅 日時: 12月20日\n📍 場所:\n  梅田\n2階')).toEqual([{ label: '日時', value: '12月20日' }, { label: '場所', value: '梅田\n2階' }])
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
    expect(replacePeople(body(['けんた', '見学の人']), ['けんた'], ['けんた', 'さくら'])).toBe(body(['けんた', 'さくら', '見学の人']))
    expect(replacePeople(body(['けんた', '見学の人']), ['けんた'], [])).toBe(body(['見学の人']))
    expect(replacePeople(body(['見学の人']), [], ['さくら'])).toBe(body(['見学の人', 'さくら']))
    expect(replacePeople(body(['さくら']), [], ['さくら'])).toBe(body(['さくら']))
  })

  it.each(['けんた・さくら', 'けんた,さくら', 'けんた/さくら', 'けんた／さくら', 'さくら＆けんた', 'けんた(Gt)', 'けんた（途中から）', 'けんたさん', '見学の人 / けんたくん', '見学の人　けんたくん'])('選んだ人が別の書き方で入っていれば触らない: %s', (line) => {
    expect(replacePeople(body(line.split('　')), [], ['けんた'])).toBeNull()
  })

  it('名前の一部が同じだけの人は、別の人として残す', () => {
    expect(replacePeople(body(['さくらの友だち', '小けんた']), [], ['さくら', 'けんた'])).toBe(body(['さくらの友だち', '小けんた', 'さくら', 'けんた']))
  })

  it('顔ぶれが同じなら何も変えない。名前のすぐ下に次の見出しがあっても合わせる', () => {
    expect(replacePeople('👥 参加メンバー\nけんた　さくら', ['けんた', 'さくら'], ['さくら', 'けんた'])).toBe('👥 参加メンバー\nけんた　さくら')
    expect(replacePeople('👥 参加メンバー\n  けんた\n🎵 曲\n1. 朝焼け', ['けんた'], ['さくら'])).toBe('👥 参加メンバー\n  さくら\n🎵 曲\n1. 朝焼け')
  })

  it('フルネームが何行かに分かれていても合わせ、入りきる所まで並べ直す', () => {
    const [all, tight] = [['佐々木 健太', '鈴木 さくら', '高橋 みなみ', '田中 颯太'], '見学の人']
    const text = body([...all, tight])
    expect(text).toContain('\n  佐々木健太　鈴木さくら　高橋みなみ\n  田中颯太　見学の人\n🎵')
    expect(replacePeople(text, all, all.slice(1))).toBe(body([...all.slice(1), tight]))
    expect(replacePeople(text, all, [])).toBe(body([tight]))
    expect(replacePeople(body([tight]), [], all)).toBe(body([tight, ...all]))
    // 姓と名を空けて手で書いてあっても、2回は書かない
    expect(replacePeople('👥 参加メンバー\n  佐々木 健太', [], ['佐々木 健太'])).toBe('👥 参加メンバー\n  佐々木 健太')
  })

  it('姓と名の間を全角で空けて手で書いてあっても、2回は書かない。別の人は残す', () => {
    const by = (line: string, before: string[], after: string[]) => replacePeople(`👥 参加メンバー\n  ${line}`, before, after)
    expect(by('佐藤　健　鈴木　花', [], ['佐藤 健', '鈴木 花'])).toBe('👥 参加メンバー\n  佐藤健　鈴木花')
    expect(by('佐藤　健　鈴木　花', ['佐藤 健', '鈴木 花'], ['鈴木 花'])).toBe('👥 参加メンバー\n  鈴木花')
    for (const line of ['西村　太郎さん', '佐藤健　西村　太郎(Gt)']) expect(by(line, [], ['西村 太郎'])).toBeNull()
    expect(by('西村　次郎', [], ['西村 太郎'])).toBe('👥 参加メンバー\n  西村　次郎　西村太郎')
    // 「・」で始めて、姓と名を空けてある
    for (const [name, after] of [['・西村　太郎', '西村 太郎'], ['・佐藤　健', '佐藤 健']]) expect(by(name, [], [after])).toBeNull()
    // ローマ字の名前は、つめても空きが残る
    expect(by('Ken　Smith', [], ['Ken Smith'])).toBe('👥 参加メンバー\n  Ken Smith')
    expect(by('Ken　Smithさん', [], ['Ken Smith'])).toBeNull()
    // 手で書いてあった人を選んだだけ。前の人の名前とつなげて読まない
    expect(by('友人　けんた', [], ['けんた'])).toBe('👥 参加メンバー\n  友人　けんた')
  })

  it('足す人は、選んであった人の後ろに入れる。補足（途中から）を取らず、入れ替えでも見学の人より前', () => {
    const by = (line: string, before: string[], after: string[]) => replacePeople(`👥 参加メンバー\n  ${line}`, before, after)
    expect(by('鈴木花　佐藤健　（途中から）', ['鈴木 花', '佐藤 健'], ['鈴木 花', '佐藤 健', '田中 太郎'])).toBe('👥 参加メンバー\n  鈴木花　佐藤健　（途中から）\n  田中太郎')
    expect(by('けんた　(遅刻)　見学: 西村', ['けんた'], ['けんた', 'さくら'])).toBe('👥 参加メンバー\n  けんた　(遅刻)　さくら　見学: 西村')
    expect(by('けんた　見学: 西村', ['けんた'], ['さくら'])).toBe('👥 参加メンバー\n  さくら　見学: 西村')
    expect(by('けんた　（見学）西村', ['けんた'], ['けんた', 'さくら'])).toBe('👥 参加メンバー\n  けんた　さくら　（見学）西村')
  })

  it('補足の付いた人を外すときは、本文に触らない。ほかの人を外すのは通る', () => {
    const by = (after: string[]) => replacePeople('👥 参加メンバー\n  鈴木花　佐藤健　（途中から）', ['鈴木 花', '佐藤 健'], after)
    for (const after of [['鈴木 花'], ['鈴木 花', '田中 太郎']]) expect(by(after)).toBeNull()
    expect(by(['佐藤 健'])).toBe('👥 参加メンバー\n  佐藤健　（途中から）')
  })

  it('名前の行を消して、次の見出しがすぐ下に来ていても足せる', () => {
    expect(replacePeople('👥 参加メンバー\n🎵 練習した曲\n\n', [], ['けんた'])).toBe('👥 参加メンバー\n  けんた\n🎵 練習した曲\n\n')
  })

  it('書き方を変えてあれば触らない', () => {
    expect(replacePeople(body(['さくら']), ['けんた', 'さくら'], ['けんた'])).toBeNull()
    expect(replacePeople('👥 参加メンバー\n  けんたさん、さくらさん', [], ['けんた'])).toBeNull()
    expect(replacePeople('👥 参加メンバー\n  けんた / さくら', ['けんた'], [])).toBeNull()
    expect(replacePeople('👥 参加メンバー\nけんた\nさくら', ['けんた'], [])).toBeNull()
    expect(replacePeople('👥 参加メンバー\n\nけんた (Gt)', [], ['けんた'])).toBeNull()
    expect(replacePeople('みんなで合わせました', ['けんた'], [])).toBeNull()
  })

  it('見出しが本文の最後でも足せる', () => {
    expect(replacePeople('👥 参加メンバー', [], ['けんた'])).toBe('👥 参加メンバー\n  けんた')
  })
})

describe('listsAllPeople（本文の「参加メンバー」に、選んだ人が全員書いてあるか）', () => {
  const body = (people: string[]) => reportTemplate({ ...parts, people })

  it('全員が書いてあれば true。手で足した人がいても、選んだ人がそろっていれば true', () => {
    expect(listsAllPeople(body(['けんた', 'さくら']), ['さくら', 'けんた'])).toBe(true)
    expect(listsAllPeople(body(['けんた', 'さくら', '見学の人']), ['けんた', 'さくら'])).toBe(true)
  })

  it('1人でも書かれていなければ false。同じ名前の人は、人数ぶん要る', () => {
    expect(listsAllPeople(body(['けんた']), ['けんた', 'さくら'])).toBe(false)
    expect(listsAllPeople(body(['けんた']), ['けんた', 'けんた'])).toBe(false)
    expect(listsAllPeople(body(['けんた', 'けんた']), ['けんた', 'けんた'])).toBe(true)
  })

  it('姓と名の間に空白のある名前も、1人として数える', () => {
    expect(listsAllPeople(body(['佐藤 健', 'さくら']), ['佐藤 健', 'さくら'])).toBe(true)
    expect(listsAllPeople(body(['佐藤 健']), ['佐藤 健', '佐藤'])).toBe(false)
  })

  it('全角の空白で書き直した名前は、同じ人として数える', () => {
    expect(listsAllPeople(body(['佐藤　健', 'さくら']), ['佐藤 健', 'さくら'])).toBe(true)
  })

  it('名前の一部だけが合う・「さん」や補足が付いているときは false（どちらの向きでも）', () => {
    expect(listsAllPeople(body(['佐藤']), ['佐藤 健'])).toBe(false)
    expect(listsAllPeople(body(['けんたさん']), ['けんた'])).toBe(false)
    expect(listsAllPeople(body(['けんた（途中から）']), ['けんた'])).toBe(false)
  })

  it('選んだ人がいない・本文に「参加メンバー」が無い・ひな形と違う書き方のときは false（ページの下の行を出す）', () => {
    expect(listsAllPeople(body(['けんた']), [])).toBe(false)
    expect(listsAllPeople('きょうは楽しかった', ['けんた'])).toBe(false)
    expect(listsAllPeople(body(['けんた、さくら']), ['けんた', 'さくら'])).toBe(false)
  })
})

describe('screenLines', () => {
  it('スマホの欄で折り返す行も数える', () => {
    expect(screenLines('')).toBe(1)
    expect(screenLines(`${'あ'.repeat(18)}\n\n${'あ'.repeat(19)}`)).toBe(4)
  })
})

describe('lostLines（下書きにあって、公開する本文には無い行）', () => {
  // 「次回に向けて」は空。公開のときに、見出しごと落ちる
  const draft = reportTemplate({ ...EMPTY_REPORT, date: '4月10日', people: ['けんた', 'さくら'], story: '新曲を合わせた。\n  テンポは 120 で確かめた。\n━━━━━' })
  const published = dropEmptyHeadings(draft)

  it('そのまま公開する・行を足すだけなら、消える行は無い（空の見出しと区切り線は、公開で落ちるので数えない）', () => {
    expect(draft).not.toBe(published)
    expect(lostLines(draft, published)).toEqual([])
    expect(lostLines(draft, `${published}\n楽しかった。`)).toEqual([])
    expect(lostLines(draft, published.replace('━━━━━', '').replace('  テンポ', 'テンポ'))).toEqual([])
  })

  it('落とした行と、書き換えた行の前の形を、下書きの順に返す', () => {
    expect(lostLines(draft, published.replace('4月10日', '4月11日').replace('  テンポは 120 で確かめた。\n', ''))).toEqual(['📅 日時: 4月10日', 'テンポは 120 で確かめた。'])
    expect(lostLines('一行目\n二行目', '')).toEqual(['一行目', '二行目'])
  })

  it('記号や絵文字だけの行も数える。同じ文が2回あって、片方だけ落としたら、1回ぶんを返す', () => {
    expect(lostLines('合わせた\n🎉🎉🎉\n(^^)/', '合わせた')).toEqual(['🎉🎉🎉', '(^^)/'])
    expect(lostLines('合わせた\n合わせた\n楽しかった', '合わせた\n楽しかった')).toEqual(['合わせた'])
    expect(lostLines('合わせた\n合わせた', '合わせた\n合わせた\n合わせた')).toEqual([])
  })

  it('参加メンバーは、名前を1人ずつ比べる。並べ直す・人を足すだけなら消えず、落とした人の名前だけを返す', () => {
    const names = (line: string) => `👥 参加メンバー\n  ${line}\n\n📝 当日の様子\n合わせた。`
    expect(lostLines(names('けんた　さくら'), names('さくら　けんた　西村さん（見学）'))).toEqual([])
    expect(lostLines(names('けんた　さくら　西村さん（見学）'), names('けんた'))).toEqual(['さくら', '西村さん（見学）'])
    // 読点や「 / 」で区切ってあっても、1人ずつ
    expect(lostLines(names('けんた、さくら / 佐藤 健'), names('佐藤健　けんた'))).toEqual(['さくら'])
    // 名前の行が2行に分かれていても、行の分け方が違っても、同じ
    expect(lostLines('👥 参加メンバー\n  けんた　さくら\n  ゆうき\n📝 当日の様子\n合わせた。', '👥 参加メンバー\n  けんた\n  さくら　ゆうき\n📝 当日の様子\n合わせた。')).toEqual([])
    // 見出しごと落とせば、全員（見出しは数えない。全員を外しただけのとき、見出しだけが残って出ないように）
    expect(lostLines(names('けんた　さくら'), '📝 当日の様子\n合わせた。')).toEqual(['けんた', 'さくら'])
  })

  it('曲を足して番号がずれただけの行は、消えたとみない。落とした曲だけを返す', () => {
    const songs = (...titles: string[]) => ['🎵 練習した曲', ...titles.map((title, i) => `${i + 1}. ${title}`)].join('\n')
    expect(lostLines(songs('カルマ', '宿命'), songs('新曲', 'カルマ', '宿命'))).toEqual([])
    expect(lostLines(songs('カルマ', '宿命', '新曲'), songs('宿命', '新曲'))).toEqual(['1. カルマ'])
    // 番号ではない数字は、そのまま比べる
    expect(lostLines('10.5 km 走った', '20.5 km 走った')).toEqual(['10.5 km 走った'])
  })

  it('空白の入れ方だけが違う行は、消えたとみない（全角と半角の空きも）', () => {
    expect(lostLines('テンポは 120 で確かめた。\n次は　来週', 'テンポは120で確かめた。\n次は 来週')).toEqual([])
  })

  it('何も書いていない下書きからは、何も消えない', () => {
    expect(lostLines('', '本文')).toEqual([])
    expect(lostLines(reportTemplate(EMPTY_REPORT), '本文')).toEqual([])
  })
})
