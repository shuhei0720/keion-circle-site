import { albumTiles, digestPost, excerpt } from '../post-digest'
import { EMPTY_REPORT, reportTemplate } from '../report-template.logic'

// これまでの活動報告と同じ書き方の本文
const OLD_STYLE = `9月練習 - 活動報告

📅 日時
  2026年9月14日(月)

📍 場所
  スタジオ梅田　本店
  https://www.google.com/maps/search/?api=1&query=スタジオ梅田　本店

👥 参加メンバー
佐藤さん　(Gt)
鈴木さん　(Vo、Gt)

━━━━━━━━━━━━━━━━━━━
📝 活動内容

ライブに向けた練習です！
くわしくは https://example.com/live を見てください。


━━━━━━━━━━━━━━━━━━━
💭 次回に向けて

ライブ頑張りましょう！
`

describe('digestPost', () => {
  it('開催日と場所を分けて、活動の内容だけを抜粋にする（題名・URL・参加メンバー・見出しは出さない）', () => {
    expect(digestPost(OLD_STYLE)).toEqual({
      facts: ['2026年9月14日(月)', 'スタジオ梅田　本店'],
      text: 'ライブに向けた練習です！ くわしくは リンク を見てください。 ライブ頑張りましょう！',
    })
  })

  it('「項目: 内容」と1行で書かれた形（自動で用意する下書き）も読める', () => {
    const content = '日時: 2026年12月24日(木) 13:00\n場所: スタジオ（梅田）\n参加: 佐藤、鈴木（2名）\n課題曲1: ワタリドリ（ボーカル: 佐藤）\n\n持ち物：楽器、譜面\n新曲を合わせました。'
    expect(digestPost(content)).toEqual({ facts: ['2026年12月24日(木) 13:00', 'スタジオ（梅田）'], text: '持ち物：楽器、譜面 新曲を合わせました。' })
  })

  it('課題曲しか書かれていなければ、曲名を並べる', () => {
    const content = '📅 日時\n  2025年9月6日(土)\n\n♪ 課題曲 1\n\n  曲名: 今宵の月のように\n  パート担当:\n    ボーカル: 東\n\n\n♪ 課題曲 2\n\n  曲名: ワタリドリ\n  パート担当:\n    ベース:'
    expect(digestPost(content)).toEqual({ facts: ['2025年9月6日(土)'], text: '課題曲: 今宵の月のように、ワタリドリ' })
    expect(digestPost('課題曲1: ワタリドリ（ボーカル: 佐藤）\n課題曲2: 宿命')).toEqual({ facts: [], text: '課題曲: ワタリドリ、宿命' })
    expect(digestPost('課題曲1: ワタリドリ（🎤\u00a0佐藤 / 🎸ベース\u00a0鈴木）\n課題曲2: 宿命')).toEqual({ facts: [], text: '課題曲: ワタリドリ、宿命' })
  })

  it('いまのひな形は、当日の様子を抜粋にする。書かれていなければ、曲名を並べる（担当は出さない）', () => {
    const live = {
      ...EMPTY_REPORT, kind: 'event' as const, date: '2026年12月19日(土) 17:00', place: 'ライブハウス 心斎橋', people: ['さくら'],
      songs: [{ title: '雨あがりの街', parts: [{ instrument: 'vocal' as const, player: 'さくら' }, { instrument: 'other' as const, player: 'りく' }] }, { title: '放課後メロディ' }],
    }
    const facts = ['2026年12月19日(土) 17:00', 'ライブハウス 心斎橋']
    expect(digestPost(reportTemplate({ ...live, story: '満員でした。' }))).toEqual({ facts, text: '満員でした。' })
    expect(digestPost(reportTemplate(live))).toEqual({ facts, text: '演奏した曲: 雨あがりの街、放課後メロディ' })
    expect(digestPost(reportTemplate({ ...live, kind: 'activity' })).text).toBe('練習した曲: 雨あがりの街、放課後メロディ')
    expect(digestPost(reportTemplate(EMPTY_REPORT))).toEqual({ facts: [], text: '' })
  })

  it('途中の曲を消して、空いた行や番号だけが残っても、残りの曲は曲として読む', () => {
    const songs = '🎵 練習した曲\n  1. 朝焼けドライブ\n  \n  3. スタートライン\n  4.\n'
    expect(digestPost(songs).text).toBe('練習した曲: 朝焼けドライブ、スタートライン')
    expect(digestPost(`${songs}\n楽しかったです。`).text).toBe('楽しかったです。')
  })

  it('絵文字の付いた「📅 日時: …」「📍 場所: …」も、開催日と場所として読む', () => {
    const post = '📅 日時: 2026年12月20日(日) 13:00\n📍 場所: スタジオ（梅田）\n👥 参加メンバー\n  けんた　さくら\n  りく\n🎵 練習した曲\n1. 朝焼け\n\n📝 当日の様子\n通しで3回。'
    expect(digestPost(post)).toEqual({ facts: ['2026年12月20日(日) 13:00', 'スタジオ（梅田）'], text: '通しで3回。' })
    expect(digestPost('📅 日時: \n📍 場所: \n👥 参加メンバー\n\n🎵 曲\n\n\n📝 当日の様子\n\n\n💭 次回に向けて\n')).toEqual({ facts: [], text: '' })
    expect(digestPost(`${post}\n\n💭 次回に向けて\nテンポを戻す。`).text).toBe('通しで3回。 テンポを戻す。')
  })

  it('番号を消した曲名の下でも、担当は曲名として読まない', () => {
    const songs = '🎵 演奏した曲\n朝の歌\n  🎤 さくら\n夜の歌\n  🎸 けんた'
    expect(digestPost(songs).text).toBe('演奏した曲: 朝の歌、夜の歌')
    expect(digestPost(`${songs}\n\n📝 当日の様子\n楽しかった`).text).toBe('楽しかった')
  })

  it('長い本文でも、抜粋をすぐに作る', () => {
    const content = `🎵 曲\n\n${'あ\n'.repeat(9_500)}\n📝 当日の様子\n通しで3回。`
    const started = performance.now()
    expect(digestPost(content).text).toBe('通しで3回。')
    expect(performance.now() - started).toBeLessThan(300)
  })

  it('番号の無い曲名は、空いた行をはさんでも、「当日の様子」までは曲として読む', () => {
    const story = '📝 当日の様子\n\n通しで3回。'
    expect(digestPost(`🎵 曲\n\n朝焼けドライブ\nスタートライン\n\n${story}`).text).toBe('通しで3回。')
    expect(digestPost(`🎵 曲\n朝焼けドライブ\n\nスタートライン\n${story}`).text).toBe('通しで3回。')
  })

  it('曲の下に、区切り線も見出しも無しで続く文章は、本文として扱う。番号の無い曲名も読む', () => {
    expect(digestPost('🎵 練習した曲\n  ・朝焼けドライブ\n  スタートライン\n\n楽しかったです。').text).toBe('楽しかったです。')
    expect(digestPost('🎵 練習した曲\n\n\n楽しかったです。').text).toBe('楽しかったです。')
    expect(digestPost('🎵 練習した曲\n  ・朝焼けドライブ\n  スタートライン').text).toBe('練習した曲: 朝焼けドライブ、スタートライン')
  })

  it('参加メンバーの下に、飾り線なしで続く文章は本文として扱う', () => {
    expect(digestPost('👥 参加メンバー\n  佐藤、鈴木\n\n楽しかったです。').text).toBe('楽しかったです。')
  })

  it('中身の無い見出しの次の見出しを、中身と取り違えない', () => {
    expect(digestPost('📍 場所\n\n👥 参加メンバー\n  \n\n━━━━\n📝 活動内容\n\n練習').facts).toEqual([])
    expect(digestPost('📍 場所\n\n👥 参加メンバー\n  \n\n━━━━\n📝 活動内容\n\n練習').text).toBe('練習')
  })

  it('見出しの無いふつうの文章は、そのまま1行にまとめる。文の途中の「場所」などは見出しと見なさない', () => {
    expect(digestPost('今日は場所を変えて練習。\n🎸の音がよかった。とても長い文なので見出しではありません。').text).toBe('今日は場所を変えて練習。 🎸の音がよかった。とても長い文なので見出しではありません。')
  })
})

describe('excerpt', () => {
  it('見出し記号・飾り線・「活動報告」だけの行を除いて、1行にまとめる', () => {
    expect(excerpt('# 活動報告\n\n━━━━━━━━\n<Aメロ>を3回合わせました。\n次回はテンポを戻します。')).toBe('<Aメロ>を3回合わせました。 次回はテンポを戻します。')
  })

  it('長いときは切って … を付ける。ちょうどの長さは切らない。絵文字の途中では切らない', () => {
    expect(excerpt('あ'.repeat(111), 110)).toBe('あ'.repeat(110) + '…')
    expect(excerpt('あ'.repeat(110), 110)).toBe('あ'.repeat(110))
    expect(excerpt('あい🎸うえお', 3)).toBe('あい🎸…')
  })

  it('活動の内容が無ければ、開催日と場所にする。空の本文は空文字', () => {
    expect(excerpt('📅 日時\n  2026年9月14日(月)\n\n📍 場所\n  スタジオ')).toBe('2026年9月14日(月) ・ スタジオ')
    expect(excerpt(null)).toBe('')
    expect(excerpt('')).toBe('')
  })
})

describe('albumTiles', () => {
  const urls = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}${i + 1}`)

  it('写真を先に、動画を後に並べる', () => {
    expect(albumTiles(['a'], ['v'])).toEqual({ tiles: [{ kind: 'photo', url: 'a' }, { kind: 'video', url: 'v' }], rest: 0 })
    expect(albumTiles([], [])).toEqual({ tiles: [], rest: 0 })
  })

  it('5つまで並べ、残りは数だけを返す', () => {
    expect(albumTiles(urls('p', 5), []).rest).toBe(0)
    const { tiles, rest } = albumTiles(urls('p', 4), urls('v', 4))
    expect(tiles.map((tile) => tile.url)).toEqual(['p1', 'p2', 'p3', 'p4', 'v1'])
    expect(rest).toBe(3)
  })
})
