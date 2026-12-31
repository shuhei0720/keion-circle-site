import { canRenameInVideos, eventForDay, filterPlayedSongs, groupPlayedSongs, joinPart, leavePart, mergeSongs, nextInstrument, ownSongs, parseSongRows, partRowKeys, playerMatcher, renamedSongs } from '../event-songs.logic'
import { parseSongs } from '../schedule.logic'
import type { EventWithSongs, Song } from '../schedule.types'

const song = (title: string, over: Partial<Song> = {}): Song => ({ title, sheetUrl: '', youtubeUrl: '', parts: [], ...over })
/** 曲の投票から足す曲。アーティストがあれば、題名のうしろに付く */
const added = (bareTitle: string, artist = '', over: Partial<Song> = {}) => ({ ...song(artist ? `${bareTitle}（${artist}）` : bareTitle, over), bareTitle })
const bass = { instrument: 'bass', player: '太郎' }
const drums = { instrument: 'drums', player: '花子' }
const titles = (songs: Song[]) => songs.map((s) => s.title)

describe('課題曲に足す', () => {
  it('うしろに足す。もうある曲は増やさず、無かった動画と担当だけを足す', () => {
    const now = [song('手で入れた曲'), song('決め直す曲', { sheetUrl: 'https://example.com/a.pdf', parts: [bass] })]
    expect(mergeSongs(now, [added('決め直す曲', '', { youtubeUrl: 'https://youtu.be/a', parts: [bass, drums] }), added('新しい曲')])).toEqual([
      song('手で入れた曲'),
      song('決め直す曲', { sheetUrl: 'https://example.com/a.pdf', youtubeUrl: 'https://youtu.be/a', parts: [bass, drums] }),
      song('新しい曲'),
    ])
  })

  it('もう入っている動画は、上書きしない。名前の空いている担当には、その楽器の人を入れる', () => {
    const now = [song('曲', { youtubeUrl: 'https://youtu.be/mine', parts: [{ instrument: 'bass', player: '' }] })]
    expect(mergeSongs(now, [added('曲', '', { youtubeUrl: 'https://youtu.be/other', parts: [bass, drums] })])).toEqual([song('曲', { youtubeUrl: 'https://youtu.be/mine', parts: [bass, drums] })])
  })

  it('アーティストを足しただけなら、同じ曲とみなす', () => {
    expect(mergeSongs([song('オレンジ', { parts: [bass] })], [added('オレンジ', 'SPYAIR', { parts: [drums] })])).toEqual([song('オレンジ（SPYAIR）', { parts: [bass, drums] })])
  })

  it('まぎらわしい題名の曲を、1つにまとめない。担当を別の曲に付けない', () => {
    // 「さくら」と「さくら（独唱）」は別の曲
    expect(mergeSongs([], [added('さくら', '', { parts: [bass] }), added('さくら（独唱）', '', { parts: [drums] })])).toEqual([song('さくら', { parts: [bass] }), song('さくら（独唱）', { parts: [drums] })])
    // 題名がぴったり同じ曲を先に探す
    expect(mergeSongs([song('オレンジ（SPYAIR）'), song('オレンジ')], [added('オレンジ', '', { parts: [bass] })])).toEqual([song('オレンジ（SPYAIR）'), song('オレンジ', { parts: [bass] })])
    // どちらの曲か分からないときは、別に足す
    expect(titles(mergeSongs([song('オレンジ（SPYAIR）'), song('オレンジ（GReeeeN）')], [added('オレンジ')]))).toEqual(['オレンジ（SPYAIR）', 'オレンジ（GReeeeN）', 'オレンジ'])
    expect(titles(mergeSongs([song('オレンジ')], [added('オレンジ', 'SPYAIR'), added('オレンジ', 'GReeeeN')]))).toEqual(['オレンジ', 'オレンジ（SPYAIR）', 'オレンジ（GReeeeN）'])
    // 題名が同じでも、別の動画が付いていれば別の曲
    expect(titles(mergeSongs([song('さくら', { youtubeUrl: 'https://youtu.be/a' })], [added('さくら', '別の歌手', { youtubeUrl: 'https://youtu.be/b' })]))).toEqual(['さくら', 'さくら（別の歌手）'])
    // 題名の無い、動画だけの課題曲
    expect(titles(mergeSongs([song('', { youtubeUrl: 'https://youtu.be/x' })], [added('（仮）新曲')]))).toEqual(['', '（仮）新曲'])
  })
})

describe('担当に入る・外れる', () => {
  const songs = [song('曲A', { parts: [bass] }), song('曲B', { parts: [{ instrument: 'drums', player: '' }] })]

  it('選んだ曲にだけ足す。名前の空いた同じ楽器の担当があれば、そこに入る', () => {
    expect(joinPart(songs, { index: 0, title: '曲A' }, 'bass', '花子')).toEqual([song('曲A', { parts: [bass, { instrument: 'bass', player: '花子' }] }), songs[1]])
    expect(joinPart(songs, { index: 1, title: '曲B' }, 'drums', '花子')[1].parts).toEqual([drums])
  })

  it('同じ担当に2回は入れない。31人目は断る', () => {
    expect(() => joinPart(songs, { index: 0, title: '曲A' }, 'bass', '太郎')).toThrow('もう担当に入っています')
    const full = [song('曲', { parts: Array.from({ length: 30 }, (_, i) => ({ instrument: 'chorus', player: `人${i}` })) })]
    expect(() => joinPart(full, { index: 0, title: '曲' }, 'bass', '太郎')).toThrow('30人まで')
    // 空いている枠に入るなら、人数は増えない
    const vacant = [song('曲', { parts: [...full[0].parts.slice(1), { instrument: 'bass', player: '' }] })]
    expect(joinPart(vacant, { index: 0, title: '曲' }, 'bass', '太郎')[0].parts.at(-1)).toEqual(bass)
  })

  it('曲の順番か題名が、画面を開いたときと違えば断る。別の曲の担当を変えない', () => {
    for (const ref of [{ index: 0, title: '曲B' }, { index: 5, title: '曲A' }, { index: NaN, title: '曲A' }, { index: 'length' } as never, null as never]) expect(() => joinPart(songs, ref, 'bass', '花子')).toThrow('課題曲が変わっています')
    expect(() => leavePart(songs, { index: 1, title: '曲A' }, 'bass', '太郎')).toThrow('課題曲が変わっています')
    expect(() => joinPart(songs, { index: -1, title: '' }, 'bass', '花子')).toThrow('曲を選んでください')
  })

  it('自分の、選んだ楽器の担当だけを外す', () => {
    const both = [song('曲', { parts: [bass, drums, { instrument: 'vocal', player: '太郎' }] })]
    expect(leavePart(both, { index: 0, title: '曲' }, 'bass', '太郎')[0].parts).toEqual([drums, { instrument: 'vocal', player: '太郎' }])
    expect(() => leavePart(both, { index: 0, title: '曲' }, 'drums', '太郎')).toThrow('この担当は外れています')
  })

  it('楽器が名前で入っている担当（以前のデータ）でも、同じ楽器の空きに入る。2回は入れない', () => {
    const saved = JSON.stringify([{ title: '曲', parts: [{ instrument: 'ドラム', player: '' }, { instrument: 'ベース', player: '太郎' }] }])
    const joined = joinPart(parseSongs(saved), { index: 0, title: '曲' }, 'drums', '花子')
    expect(joined[0].parts).toEqual([drums, bass])
    expect(() => joinPart(parseSongs(saved), { index: 0, title: '曲' }, 'bass', '太郎')).toThrow('もう担当に入っています')
  })
})

describe('partRowKeys（担当の行を見分ける番号）', () => {
  it('数が合っていれば、渡した配列をそのまま返す', () => {
    const keys = [0, 2]
    expect(partRowKeys(keys, 2)).toBe(keys)
    const none: number[] = []
    expect(partRowKeys(none, 0)).toBe(none)
  })

  it('行が増えたら、うしろに、まだ無い番号を足す', () => {
    expect(partRowKeys([], 3)).toEqual([0, 1, 2])
    // 途中の行を外したあと（[0, 1, 2] → [0, 2]）に足しても、残っている行の番号と重ならない
    expect(partRowKeys([0, 2], 4)).toEqual([0, 2, 3, 4])
  })

  it('行が減っていたら、前から残す', () => {
    expect(partRowKeys([0, 2, 3], 2)).toEqual([0, 2])
    expect(partRowKeys([4], 0)).toEqual([])
  })
})

describe('演奏した曲', () => {
  const event = (title: string, date: string, songs: Song[]) => ({ id: title, title, date: new Date(date), songs })
  const events = [
    event('冬のライブ', '2036-12-01T18:00:00Z', [song('Ｒａｙ', { parts: [bass, { instrument: 'vocal', player: '' }] }), song('楓')]),
    event('夏のライブ', '2036-07-01T18:00:00Z', [song('ray ', { youtubeUrl: 'https://youtu.be/ray', parts: [drums] }), song('', { youtubeUrl: 'https://youtu.be/x' })]),
  ]
  const played = groupPlayedSongs(events)

  it('同じ曲を1つにまとめる。表記の揺れは無視し、動画は、ある回のものを使う。題名の無い曲と、名前の無い担当は出さない', () => {
    const [winter, summer] = events.map(({ id, title, date }) => ({ id, title, date }))
    expect(played).toEqual([
      { title: 'Ｒａｙ', youtubeUrl: 'https://youtu.be/ray', times: [{ event: winter, parts: [bass] }, { event: summer, parts: [drums] }] },
      { title: '楓', youtubeUrl: '', times: [{ event: winter, parts: [] }] },
    ])
  })

  it('曲名・メンバー・ライブで絞り込む。空白で区切ると、すべてを含むものだけ', () => {
    const find = (query: string) => filterPlayedSongs(played, query).map((song) => song.title)
    expect(find('')).toEqual(['Ｒａｙ', '楓'])
    expect(find('RAY')).toEqual(['Ｒａｙ'])
    expect(find('花子')).toEqual(['Ｒａｙ'])
    expect(find('冬')).toEqual(['Ｒａｙ', '楓'])
    expect(find('冬　楓')).toEqual(['楓'])
    expect(find('無い曲')).toEqual([])
    expect(filterPlayedSongs(groupPlayedSongs([event('春のライブ', '2036-04-01T18:00:00Z', [song('ロビンソン')])]), 'ろびん').map(({ title }) => title)).toEqual(['ロビンソン'])
  })

  it('ひらがなとカタカナの題名は、別の曲として残す', () => {
    expect(groupPlayedSongs([event('春のライブ', '2036-04-01T18:00:00Z', [song('さくら'), song('サクラ')])]).map(({ title }) => title)).toEqual(['さくら', 'サクラ'])
  })
})

describe('nextInstrument', () => {
  it('まだ無い楽器を、バンドの編成の順に選ぶ。全部あれば「その他」', () => {
    const parts = (...instruments: string[]) => instruments.map((instrument) => ({ instrument }))
    expect(nextInstrument([])).toBe('vocal')
    expect(nextInstrument(parts('vocal', 'bass'))).toBe('lead_guitar')
    expect(nextInstrument(parts('vocal', 'lead_guitar', 'backing_guitar', 'bass', 'drums', 'keyboard'))).toBe('other')
  })
})

describe('ある日の活動・ある人の曲', () => {
  const event = (id: string, day: string, ...songs: Song[]): EventWithSongs => ({ id, title: id, date: new Date(`${day}T18:00:00Z`), songs })
  // 新しい順
  const events = [event('次の次', '2037-09-01', song('曲C')), event('曲なし', '2037-08-15'), event('次', '2037-08-01', song('曲B')), event('前', '2037-03-01', song('曲A'))]
  const near = (day: string) => eventForDay(events, new Date(`${day}T00:00:00Z`))?.id

  it('その日からあとで、いちばん近いライブの曲にする。無ければ、直前のライブ', () => {
    expect(near('2037-06-01')).toBe('次')
    expect(near('2037-08-01')).toBe('次')
    expect(near('2037-08-02')).toBe('次の次')
    expect(near('2037-12-01')).toBe('次の次')
    expect(eventForDay([event('曲なし', '2037-08-15'), event('動画だけ', '2037-08-15', song(''))], new Date())).toBeNull()
  })

  it('名前が担当に入っている曲だけを、ライブごとに出す。1曲で2つ担当していれば、楽器を並べる', () => {
    const both = song('曲A', { parts: [bass, { instrument: 'vocal', player: ' 太郎 ' }, drums] })
    const [live, other] = [event('ライブ', '2037-08-01', both, song('曲B', { parts: [drums] }), song('', { parts: [bass] })), event('ほか', '2037-03-01', song('曲C', { parts: [drums] }))]
    const isPlayer = playerMatcher(['太郎', '花子'])
    expect(ownSongs([live, other], (player) => isPlayer(player, '太郎'))).toEqual([{ event: { id: 'ライブ', title: 'ライブ', date: live.date }, songs: [{ title: '曲A', instruments: ['ベース', 'ボーカル'] }] }])
    // 名字とフルネームで、同じ楽器に2回入っているとき
    const twice = event('ライブ', '2037-08-01', song('曲A', { parts: [{ instrument: 'bass', player: '相川' }, { instrument: 'bass', player: '相川空' }] }))
    const named = playerMatcher(['相川空'])
    expect(ownSongs([twice], (player) => named(player, '相川空'))[0].songs).toEqual([{ title: '曲A', instruments: ['ベース'] }])
  })
})

describe('担当の名前が、だれのことか', () => {
  /** 担当に書かれた名前 → 当てはまるメンバーの名前 */
  const match = (names: (string | null)[], player: string) => names.filter((name) => playerMatcher(names)(player, name))

  it('同じ名前の人。全角と半角、大文字と小文字、空白の違いは無視する', () => {
    expect(match(['相川 空', '相川空太'], '相川空')).toEqual(['相川 空'])
    expect(match(['Aiko'], 'ＡＩＫＯ')).toEqual(['Aiko'])
    // 同じ名前のアカウントが2つあれば、両方
    expect(match(['相川空', '相川 空'], ' 相川空 ')).toEqual(['相川空', '相川 空'])
  })

  it('名字だけなら、当てはまる人が1人のときだけ', () => {
    expect(match(['相川空', '井上 海', null], '相川')).toEqual(['相川空'])
    expect(match(['相川空', '井上 海'], '井上')).toEqual(['井上 海'])
    expect(match(['井上 海', 'Rin Sato'], '海')).toEqual(['井上 海'])
    expect(match(['Rin Sato'], 'rin')).toEqual(['Rin Sato'])
    expect(match(['相川空', '相川 陸'], '相川')).toEqual([])
    // その名前のままの人がいれば、その人だけ
    expect(match(['相川', '相川空'], '相川')).toEqual(['相川'])
  })

  it('当てはまるとは言えない名前では、だれにもしない', () => {
    expect(match(['東野空'], '東')).toEqual([])
    expect(match(['佐々木 空'], '佐々')).toEqual([])
    // 空白のある担当はフルネームなので、名前の途中まで同じ人には当てない
    expect(match(['相川空太'], '相川 空')).toEqual([])
    expect(match(['ひなた', 'Rintaro'], 'ひな')).toEqual([])
    expect(match(['Rintaro'], 'Rin')).toEqual([])
    expect(match(['相川空', null, ' '], '')).toEqual([])
    expect(match(['相川空', null], '名前未設定')).toEqual([])
  })
})

describe('課題曲の題名を直す', () => {
  const canRename = (rows: [was: string | undefined, title: string][], videoTitles: string[]) => {
    const songs = rows.map(([was, title]) => ({ was, title }))
    return songs.map((one) => canRenameInVideos(one, songs, videoTitles))
  }

  it('動画に付いた曲の題名を変えたときだけ、一緒に直せる', () => {
    expect(canRename([['カルマ', ' Karma '], ['宿命', '宿命 ']], ['カルマ', '宿命'])).toEqual([true, false])
    // 動画に付いていない曲・空にした曲・足した曲
    expect(canRename([['カルマ', 'Karma'], ['宿命', ' '], [undefined, '天体観測']], ['宿命'])).toEqual([false, false, false])
  })

  it('ほかの曲と混ざるときは、直せない', () => {
    // 入れ替えた・片方を外して同じ題名にした・同じ題名の2曲を別々に直した・同じ題名の曲が残っている
    expect(canRename([['A', 'B'], ['B', 'A']], ['A', 'B'])).toEqual([false, false])
    expect(canRename([['A', 'B']], ['A', 'B'])).toEqual([false])
    expect(canRename([['即興', '即興1'], ['即興', '即興2']], ['即興'])).toEqual([false, false])
    expect(canRename([['A', 'A2'], [undefined, 'A']], ['A'])).toEqual([false, false])
    // 別々の2曲を同じ題名にした・もうある曲と同じ題名にした
    expect(canRename([['A', 'C'], ['B', 'C ']], ['A', 'B'])).toEqual([false, false])
    expect(canRename([['A', 'C'], ['C', 'C']], ['A'])).toEqual([false, false])
  })

  it('直すと選んだ行だけを読む', () => {
    expect(renamedSongs(JSON.stringify([{ title: ' Karma ', was: 'カルマ' }, { title: '宿命' }, { title: '', was: 'A' }, null]))).toEqual([{ from: 'カルマ', to: 'Karma' }])
    expect(renamedSongs('{}')).toEqual([])
  })
})

describe('parseSongRows（端末に残した、入力の途中の課題曲を読む）', () => {
  it('残したものを、そのまま読む。番号は付け直し、知らない項目は落とす', () => {
    const kept = [{ key: 3, ...song('曲A', { parts: [bass, { instrument: '', player: '' }] }), was: '曲', keepsVideos: true }, { key: 5, ...song(''), extra: 1 }]
    expect(parseSongRows(JSON.parse(JSON.stringify(kept)))).toEqual([
      { ...kept[0], key: 0 },
      { ...song(''), key: 1 },
    ])
    expect(parseSongRows([])).toEqual([])
  })

  it.each([
    ['並びでない', 'x'],
    ['無い', undefined],
    ['空の行', [null]],
    ['題名が無い', [{ sheetUrl: '', youtubeUrl: '', parts: [] }]],
    ['担当が並びでない', [{ ...song('曲'), parts: {} }]],
    ['担当の名前が文字でない', [{ ...song('曲'), parts: [{ instrument: 'bass', player: 1 }] }]],
  ])('形が違えば使わない: %s', (_label, raw) => {
    expect(parseSongRows(raw)).toBeNull()
  })
})
