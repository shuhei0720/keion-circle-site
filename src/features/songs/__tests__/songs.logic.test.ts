import { ValidationError } from '@/lib/errors'
import {
  buildSongPollText,
  chosenByRank,
  countVotes,
  formatLength,
  isSameSong,
  mergeVotes,
  overLimitMessage,
  parseCandidateInput,
  parseLength,
  parseSongPollInput,
  pasteResultText,
  rankCandidates,
  toEventSong,
  votersToRemind,
  withoutKnownSongs,
} from '../songs.logic'
import type { SongCandidate, VoteValue } from '../songs.types'

const candidate = (title: string, values: VoteValue[] = [], extra: Partial<SongCandidate> = {}): SongCandidate => ({
  id: title,
  title,
  artist: null,
  youtubeUrl: null,
  lyricsUrl: null,
  seconds: null,
  note: null,
  chosen: false,
  createdBy: null,
  votes: values.map((value, i) => ({ user: { id: `u${i}`, name: `人${i}`, avatarUrl: null }, value })),
  parts: [],
  ...extra,
})

describe('点と順位', () => {
  it('◎3点・○2点・△1点で数え、多い順に並べる。同じ点は同じ順位で、次の順位はとばす。0点には付けない', () => {
    const ranked = rankCandidates([
      candidate('票なし'),
      candidate('2位の片方', ['good', 'fair']),
      candidate('1位', ['best', 'best', 'good', 'fair']),
      candidate('2位で◎あり', ['best']),
      candidate('4位', ['fair']),
    ])
    expect(ranked.map(({ candidate: c, points, rank }) => [c.title, points, rank])).toEqual([
      ['1位', 9, 1],
      ['2位で◎あり', 3, 2],
      ['2位の片方', 3, 2],
      ['4位', 1, 4],
      ['票なし', 0, null],
    ])
    expect(ranked[0].counts).toEqual({ best: 2, good: 1, fair: 1 })
  })
})

it('決まった曲は、点の多い順に並べる。同じ点なら、出した順のまま', () => {
  const chosen = { chosen: true }
  const candidates = [candidate('出した順で1番', [], chosen), candidate('選ばれない曲', ['best', 'best']), candidate('○が1つ', ['good'], chosen), candidate('△が2つ', ['fair', 'fair'], chosen), candidate('出した順で5番', [], chosen)]
  expect(chosenByRank(candidates).map(({ title }) => title)).toEqual(['○が1つ', '△が2つ', '出した順で1番', '出した順で5番'])
  expect(chosenByRank(candidates).map(({ title }) => title)).toEqual(rankCandidates(candidates).flatMap((song) => (song.candidate.chosen ? [song.candidate.title] : [])))
})

describe('持ち票', () => {
  it('◎2票・○3票・△4票まで。超えた分だけを知らせる', () => {
    expect(overLimitMessage({ best: 2, good: 3, fair: 4 })).toBeNull()
    expect(overLimitMessage({ best: 3, good: 3, fair: 5 })).toBe('◎は2票まで（いま3票）、△は4票まで（いま5票）です')
    expect(countVotes(['best', 'fair', 'best'])).toEqual({ best: 2, good: 0, fair: 1 })
  })

  it('送られた候補は置き換え、画面に無かった候補の票は残す。消えた候補の票は捨てる', () => {
    expect(mergeVotes({ a: 'best', b: 'good', gone: 'best' }, { a: 'none', c: 'fair', gone: 'best' }, ['a', 'b', 'c'])).toEqual({ b: 'good', c: 'fair' })
  })

  it('画面を開いたときと同じ値は、変えていないとみなす。別の画面で入れた票を消さない', () => {
    // 開いたときは a も b も空。そのあと別の画面で a に◎を入れ、この画面では b だけを選んだ
    expect(mergeVotes({ a: 'best' }, { a: 'none', b: 'good' }, ['a', 'b'], { a: 'none', b: 'none' })).toEqual({ a: 'best', b: 'good' })
    // この画面でも a を変えていれば、あとから保存した方にする
    expect(mergeVotes({ a: 'best' }, { a: 'fair' }, ['a'], { a: 'none' })).toEqual({ a: 'fair' })
    expect(mergeVotes({ a: 'best' }, { a: 'none' }, ['a'], { a: 'best' })).toEqual({})
    // 別の画面で入れた票のために超えたときは、減らす相手が画面に見えないので、読み込み直してもらう
    expect(() => mergeVotes({ a: 'best' }, { a: 'none', b: 'best', c: 'best' }, ['a', 'b', 'c'], { a: 'none', b: 'none', c: 'none' })).toThrow('ページを読み込み直してください')
    expect(() => mergeVotes({ a: 'best' }, { a: 'best', b: 'best', c: 'best' }, ['a', 'b', 'c'], { a: 'best', b: 'none', c: 'none' })).toThrow('減らして保存してください')
  })

  it('残した票と合わせて超えるときと、知らない値は断る', () => {
    expect(() => mergeVotes({ a: 'best', b: 'best' }, { c: 'best' }, ['a', 'b', 'c'])).toThrow('◎は2票まで（いま3票）です。減らして保存してください')
    expect(() => mergeVotes({}, { a: 'yes' }, ['a'])).toThrow(ValidationError)
    // 名前の付いた候補が無いときに、オブジェクトの元からある名前を拾わない
    expect(mergeVotes({}, {}, ['constructor'])).toEqual({})
  })
})

describe('曲の長さ', () => {
  it.each([
    ['4:30', 270],
    ['４：３０', 270],
    ['04:30:00', 270],
    ['0:59', 59],
    ['12:05', 725],
    ['', null],
    [' ', null],
    ['4.5', undefined],
    ['4:60', undefined],
    ['0:00', undefined],
    ['4分', undefined],
    ['1:04:30', undefined],
  ])('%s → %s', (text, seconds) => {
    expect(parseLength(text)).toBe(seconds)
  })

  it('秒は2桁でそろえる', () => {
    expect([59, 60, 245, 725].map(formatLength)).toEqual(['0:59', '1:00', '4:05', '12:05'])
  })
})

describe('入力の検証', () => {
  const song = { title: ' ロキ\n', artist: '', youtubeUrl: 'https://youtu.be/abc', lyricsUrl: '', length: '4:00', note: '' }

  it('候補: 空の項目は null にする', () => {
    expect(parseCandidateInput(song)).toEqual({ title: 'ロキ', artist: null, youtubeUrl: 'https://youtu.be/abc', lyricsUrl: null, seconds: 240, note: null })
  })

  it.each([
    [{ title: ' ' }, '曲名を入力してください'],
    [{ title: 'あ'.repeat(101) }, '曲名は100文字以内で入力してください'],
    [{ youtubeUrl: 'javascript:alert(1)' }, '動画の URL が正しくありません'],
    [{ youtubeUrl: 'https://youtu.be/a b' }, '動画の URL が正しくありません'],
    [{ youtubeUrl: 'https://youtube.com@example.com/' }, '動画の URL が正しくありません'],
    [{ lyricsUrl: 'uta-net.com/1' }, '歌詞の URL が正しくありません'],
    [{ length: '4分半' }, '曲の長さは 4:30 の形で入力してください'],
    [{ note: 'あ'.repeat(201) }, 'ひとことは200文字以内で入力してください'],
  ])('候補: %j は断る', (patch, message) => {
    expect(() => parseCandidateInput({ ...song, ...patch })).toThrow(message)
  })

  it('候補: URL は1000文字まで', () => {
    const url = (length: number) => `https://example.com/${'a'.repeat(length - 20)}`
    expect(parseCandidateInput({ ...song, lyricsUrl: url(1000) }).lyricsUrl).toHaveLength(1000)
    expect(() => parseCandidateInput({ ...song, lyricsUrl: url(1001) })).toThrow('歌詞の URL が正しくありません')
  })

  it('候補: 長すぎる URL は、URL として読まずに断る', () => {
    // 重ねる記号を何万個も並べたホスト名。URL として読ませると、長さの2乗の時間がかかる（この数で数秒）
    const started = Date.now()
    expect(() => parseCandidateInput({ ...song, youtubeUrl: `https://a${'\u0301\u0316'.repeat(40_000)}.com/` })).toThrow('動画の URL が正しくありません')
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('投票: 締切は、その日の終わりまで', () => {
    expect(parseSongPollInput({ title: '春のライブ', description: '', deadline: '2027-02-10', eventId: '' })).toEqual({
      title: '春のライブ',
      description: null,
      deadline: new Date('2027-02-10T23:59:00.000Z'),
      eventId: null,
    })
    expect(() => parseSongPollInput({ title: '', description: '', deadline: '', eventId: '' })).toThrow('題名を入力してください')
    expect(() => parseSongPollInput({ title: 'a', description: '', deadline: '来週', eventId: '' })).toThrow('締切の日付が正しくありません')
  })

  it('投票: 保存するときは、過ぎた日の締切を断る。今日と、直すときの変えていない締切は通す', () => {
    // 日本時刻 2027-02-11 0:00 と、その1分前
    const [today, lastMinute] = [new Date('2027-02-10T15:00:00.000Z'), new Date('2027-02-10T14:59:00.000Z')]
    const parse = (deadline: string, now: Date, current: Date | null = null) => parseSongPollInput({ title: '春のライブ', description: '', deadline, eventId: '' }, { now, current }).deadline
    expect(() => parse('2027-02-10', today)).toThrow('締切に、過ぎた日は選べません')
    expect(parse('2027-02-10', lastMinute)).toEqual(new Date('2027-02-10T23:59:00.000Z'))
    expect(parse('2027-02-11', today)).toEqual(new Date('2027-02-11T23:59:00.000Z'))
    expect(parse('2027-02-10', today, new Date('2027-02-10T23:59:00.000Z'))).toEqual(new Date('2027-02-10T23:59:00.000Z'))
    expect(() => parse('2027-02-09', today, new Date('2027-02-10T23:59:00.000Z'))).toThrow('締切に、過ぎた日は選べません')
    expect(parse('', today, new Date('2027-02-10T23:59:00.000Z'))).toBeNull()
  })
})

describe('同じ曲', () => {
  it('大文字・全角・空白・記号の違いは同じとみなす。アーティストが違えば別の曲', () => {
    expect(isSameSong({ title: "Don't Stop Me Now ", artist: 'QUEEN' }, { title: 'dont stop me now', artist: 'Ｑueen' })).toBe(true)
    expect(isSameSong({ title: 'オレンジ', artist: 'SPYAIR' }, { title: 'オレンジ', artist: null })).toBe(true)
    expect(isSameSong({ title: 'オレンジ', artist: 'SPYAIR' }, { title: 'オレンジ', artist: 'GReeeeN' })).toBe(false)
    // 記号だけの題名どうしを、同じにしない
    expect(isSameSong({ title: '!!!', artist: null }, { title: '...', artist: null })).toBe(false)
  })

  it('もう出ている曲と、貼った中で重なる曲を除く', () => {
    const songs = ['ロキ', 'Ray', 'ロキ', 'BURN'].map((title) => parseCandidateInput({ title, artist: '', youtubeUrl: '', lyricsUrl: '', length: '', note: '' }))
    expect(withoutKnownSongs(songs, [{ title: 'ray', artist: null }]).map((song) => song.title)).toEqual(['ロキ', 'BURN'])
  })
})

it('まとめて貼ったあとの知らせ: 1曲も足さなかったときは「0曲を足しました」と言わない', () => {
  expect(pasteResultText(2, 0)).toBe('2曲を足しました。')
  expect(pasteResultText(1, 3)).toBe('1曲を足しました。3曲は、もう出ているのでとばしました。')
  expect(pasteResultText(0, 1)).toBe('足した曲はありません。1曲は、もう出ています。')
  expect(pasteResultText(0, 0)).toBe('足した曲はありません。')
})

it('決まった曲は、アーティスト名を題名に添えて、動画と担当ごと課題曲にする', () => {
  const chosen = candidate('怪獣の花唄', [], { artist: 'Vaundy', youtubeUrl: 'https://youtu.be/v', parts: [{ id: 'p', instrument: 'bass', player: '太郎', addedBy: 'u' }] })
  expect(toEventSong(chosen)).toEqual({ bareTitle: '怪獣の花唄', title: '怪獣の花唄（Vaundy）', sheetUrl: '', youtubeUrl: 'https://youtu.be/v', parts: [{ instrument: 'bass', player: '太郎' }] })
})

it('投票のお願いには、題名・URL・締切が入る', () => {
  const text = buildSongPollText({ title: '春のライブの曲', deadline: new Date('2027-02-10T23:59:00.000Z') }, 'https://example.com/songs/a')
  expect(text).toBe('【曲の投票】春のライブの曲\nhttps://example.com/songs/a\n候補を出して、投票をお願いします。\n締切: 2月10日(水)')
})

describe('votersToRemind（催促する相手）', () => {
  const members = [
    { id: 'me', name: 'わたし' },
    { id: 'a', name: 'あおい' },
    { id: 'b', name: null },
  ]
  const votedBy = (...ids: string[]) => [{ votes: ids.map((id) => ({ value: 'best' as const, user: { id, name: id, avatarUrl: null } })) }]

  it('まだ1票も入れていない人の名前を返す。送る本人は、まだでも入れない', () => {
    expect(votersToRemind(members, votedBy(), 'me')).toEqual(['あおい', '名前未設定'])
    expect(votersToRemind(members, votedBy('a'), 'me')).toEqual(['名前未設定'])
    // 本人が投票済みなら、ほかのまだの人をそのまま返す
    expect(votersToRemind(members, votedBy('me'), 'me')).toEqual(['あおい', '名前未設定'])
  })

  it('残っているのが送る本人だけなら、空（催促のボタンは出さない）。全員が済んでいても空', () => {
    expect(votersToRemind(members, votedBy('a', 'b'), 'me')).toEqual([])
    expect(votersToRemind(members, votedBy('me', 'a', 'b'), 'me')).toEqual([])
  })
})
