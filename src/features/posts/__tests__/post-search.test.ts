import { searchPosts, type PostMatch, type SearchablePost } from '../post-search'

const post = (over: Partial<SearchablePost>): SearchablePost => ({
  id: 'p1',
  title: '4月の練習',
  content: '',
  createdAt: new Date('2027-04-10T03:00:00.000Z'),
  people: [],
  schedules: [],
  places: [],
  songs: [],
  ...over,
})
const search = (posts: SearchablePost[], query: string) => searchPosts(posts, query, 50).hits
const ids = (posts: SearchablePost[], query: string) => search(posts, query).map((hit) => hit.id)
/** 1件だけの結果の、「どこ:一致した所」 */
const where = (target: SearchablePost, query: string) => search([target], query)[0]?.matches.map(({ label, hit }) => `${label}:${hit}`)
/** 1行の中で、一致した所（印を付けて出す所）を、前から順に */
const marked = ({ hit, afterParts }: PostMatch) => [hit, ...afterParts.filter((part) => part.hit).map((part) => part.text)]

it('題名・本文・名前・予定の題名と場所・課題曲で探せる。どこに書いてあったかを付ける', () => {
  const target = post({ title: '春のライブ', content: '楽しかった', people: ['太郎'], schedules: ['定期演奏会'], places: ['難波スタジオ'], songs: ['ロビンソン'] })
  const where = (query: string) => search([target, post({ id: 'other' })], query).map((hit) => [hit.id, hit.matches.map(({ label, hit: text }) => `${label}:${text}`)])
  expect(where('ライブ')).toEqual([['p1', []]])
  expect(where('楽しかった')).toEqual([['p1', ['本文:楽しかった']]])
  expect(where('太郎')).toEqual([['p1', ['参加:太郎']]])
  expect(where('演奏会')).toEqual([['p1', ['予定:演奏会']]])
  expect(where('難波')).toEqual([['p1', ['場所:難波']]])
  expect(where('ロビンソン')).toEqual([['p1', ['課題曲:ロビンソン']]])
})

it('全角と半角、大文字と小文字、ひらがなとカタカナの違いを無視する。出すのは、幅だけをそろえた文', () => {
  const posts = [post({ content: 'ﾛﾋﾞﾝｿﾝ と BURN' })]
  for (const query of ['ロビンソン', 'ろびんそん', 'ﾛﾋﾞﾝｿﾝ', 'ｂｕｒｎ', 'burn']) expect(ids(posts, query)).toEqual(['p1'])
  expect(search(posts, 'ろびんそん burn')[0].matches.map(marked)).toEqual([['ロビンソン', 'BURN']])
})

it('空白で区切ると、すべてを含む報告だけになる。別の所に書いてあってもよい', () => {
  const posts = [post({ id: 'both', content: 'ロビンソン', places: ['難波'] }), post({ id: 'one', content: 'ロビンソン' })]
  expect(ids(posts, 'ロビンソン　難波')).toEqual(['both'])
  expect(ids(posts, ' ロビンソン ')).toEqual(['both', 'one'])
})

it('ことばが無ければ、何も出さない', () => {
  expect(ids([post({})], '')).toEqual([])
  expect(ids([post({})], ' 　')).toEqual([])
})

it('長い本文は、一致した所の前後だけを出す。改行は空白にし、絵文字の途中で切らない', () => {
  const [{ matches }] = search([post({ content: `${'🎸'.repeat(30)}\n曲は\nロビンソン${'🎤'.repeat(50)}` })], 'ロビンソン')
  expect(matches).toMatchObject([{ label: '本文', before: `…${'🎸'.repeat(12)} 曲は `, hit: 'ロビンソン', after: `${'🎤'.repeat(40)}…` }])
  const [short] = search([post({ content: '曲はロビンソン。' })], 'ロビンソン')
  expect(short.matches).toEqual([{ label: '本文', before: '曲は', hit: 'ロビンソン', after: '。', afterParts: [{ text: '。', hit: false }] }])
  expect(search([post({ content: '曲はロビンソン' })], 'ロビンソン')[0].matches).toMatchObject([{ after: '', afterParts: [] }])
})

describe('2つのことばが、同じ所で一致したとき', () => {
  it('近くにあれば、1行にまとめる（同じ文を2回出さない）。それぞれの一致した所は分かる', () => {
    const [{ matches }] = search([post({ people: ['中村 結衣'] })], '中村 結衣')
    expect(matches).toEqual([{ label: '参加', before: '', hit: '中村', after: ' 結衣', afterParts: [{ text: ' ', hit: false }, { text: '結衣', hit: true }] }])
    const [song] = search([post({ songs: ['小さな恋のうた'] })], '小さな うた')
    expect(song.matches.map(({ before, hit, after }) => [before, hit, after])).toEqual([['', '小さな', '恋のうた']])
    expect(song.matches.map(marked)).toEqual([['小さな', 'うた']])
  })

  it('後ろのことばを先に打っても、文の順に出す', () => {
    const [{ matches }] = search([post({ songs: ['小さな恋のうた'] })], 'うた 小さな')
    expect(matches.map(({ before, hit, after }) => [before, hit, after])).toEqual([['', '小さな', '恋のうた']])
    expect(matches.map(marked)).toEqual([['小さな', 'うた']])
  })

  it('重なる所と、続いている所は、1つにつなぐ', () => {
    expect(search([post({ songs: ['小さな恋のうた'] })], '小さな恋 恋のうた')[0].matches.map(marked)).toEqual([['小さな恋のうた']])
    expect(search([post({ songs: ['小さな恋のうた'] })], '小さな 恋の')[0].matches.map(marked)).toEqual([['小さな恋の']])
  })

  it('出す文に収まる所までは1行。それより離れていれば、行を分ける', () => {
    const body = (gap: number) => post({ content: `ロビンソン${'あ'.repeat(gap)}チェリー` })
    expect(search([body(36)], 'ロビンソン チェリー')[0].matches.map(marked)).toEqual([['ロビンソン', 'チェリー']])
    const apart = search([body(37)], 'ロビンソン チェリー')[0].matches
    expect(apart.map(marked)).toEqual([['ロビンソン'], ['チェリー']])
    expect(apart[0].after).toBe(`${'あ'.repeat(37)}チェリ…`)
    // 行を分けたときも、文の順に出す
    expect(search([body(37)], 'チェリー ロビンソン')[0].matches.map(marked)).toEqual([['ロビンソン'], ['チェリー']])
  })

  it('3つのことばで、後ろの2つが近いときは、近いものだけをまとめる', () => {
    const target = post({ content: `ロビンソン${'あ'.repeat(60)}チェリー と 空も飛べるはず` })
    expect(search([target], 'ロビンソン チェリー 空も')[0].matches.map(marked)).toEqual([['ロビンソン'], ['チェリー', '空も']])
  })

  it('3つのことばを、どの順で打っても、行のまとまりと印は同じ', () => {
    const near = post({ content: `新宿で練習をした。${'あ'.repeat(32)}難波` })
    const lines = (target: SearchablePost, query: string) => search([target], query)[0].matches.map(marked)
    for (const query of ['新宿 難波 で練習', '新宿 で練習 難波', '難波 で練習 新宿', 'で練習 難波 新宿']) expect(lines(near, query)).toEqual([['新宿で練習', '難波']])
    // 先頭の一致から40文字に収まらないものは、次の行。その行にも、収まるものをまとめる
    const far = post({ content: `カノン${'あ'.repeat(20)}ソラニン${'あ'.repeat(20)}チェリー` })
    for (const query of ['カノン ソラニン チェリー', 'チェリー ソラニン カノン', 'ソラニン チェリー カノン']) expect(lines(far, query)).toEqual([['カノン', 'ソラニン'], ['チェリー']])
  })

  it('別の所で一致したものは、所の並びの順に出す（打った順ではない）', () => {
    expect(where(post({ people: ['結衣'], songs: ['中村'] }), '結衣 中村')).toEqual(['課題曲:中村', '参加:結衣'])
  })

  it('別の所で一致したものは、まとめない', () => {
    expect(where(post({ people: ['中村 結衣', '結衣'], songs: ['中村'] }), '中村 結衣')).toEqual(['課題曲:中村', '参加:結衣'])
  })
})

it('曲名などと本文の両方に書いてあるときは、曲名などのほうを出す', () => {
  const target = post({ content: '難波でロビンソン。太郎', people: ['太郎'], places: ['難波'], songs: ['ロビンソン'], schedules: ['太郎の会'] })
  expect(where(target, 'ロビンソン 難波 太郎')).toEqual(['課題曲:ロビンソン', '場所:難波', '参加:太郎'])
})

it('空白のあるなしを無視する。一致した所は、もとの空白ごと出す', () => {
  expect(where(post({ people: ['山田 太郎'] }), '山田太郎')).toEqual(['参加:山田 太郎'])
  expect(where(post({ people: ['山田　太郎'] }), '太郎')).toEqual(['参加:太郎'])
  expect(where(post({ content: '1曲目は ロビン\nソン です' }), 'ロビンソン')).toEqual(['本文:ロビン ソン'])
  expect(ids([post({ title: '天体 観測' })], '天体観測')).toEqual(['p1'])
})

it('波線の種類と、小文字にすると長さの変わる文字で、ずれない', () => {
  expect(where(post({ content: '夏〜冬' }), '夏～冬')).toEqual(['本文:夏〜冬'])
  expect(where(post({ content: 'İstanbul の夜、ロビンソン' }), 'ロビンソン')).toEqual(['本文:ロビンソン'])
})

it('返すのは決めた数まで。見つかった全部の数も返す', () => {
  const posts = Array.from({ length: 3 }, (_, i) => post({ id: `p${i}`, content: '難波' }))
  expect(searchPosts(posts, '難波', 2)).toMatchObject({ hits: [{ id: 'p0' }, { id: 'p1' }], total: 3 })
})
