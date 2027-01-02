import { canRenameInVideos, copiedParts, eventForDay, filterPlayedSongs, groupPlayedSongs, joinPart, leavePart, mergeSongs, nextInstrument, ownSongs, parseSongRows, partRowKeys, playerMatcher, renamePlayer, renamedSongs, scheduleVersion, withMemberChanges } from '../event-songs.logic'
import { parseSongs } from '../schedule.logic'
import type { EventWithSongs, Song, SongPart } from '../schedule.types'

const song = (title: string, over: Partial<Song> = {}): Song => ({ title, sheetUrl: '', youtubeUrl: '', parts: [], ...over })
/** 曲の投票から足す曲。アーティストがあれば、題名のうしろに付く */
const added = (bareTitle: string, artist = '', over: Partial<Song> = {}) => ({ ...song(artist ? `${bareTitle}（${artist}）` : bareTitle, over), bareTitle })
const bass = { instrument: 'bass', player: '太郎' }
const drums = { instrument: 'drums', player: '花子' }
/** 空いている担当に入った人 */
const filled = (part: SongPart): SongPart => ({ ...part, slot: true })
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
    expect(mergeSongs(now, [added('曲', '', { youtubeUrl: 'https://youtu.be/other', parts: [bass, drums] })])).toEqual([song('曲', { youtubeUrl: 'https://youtu.be/mine', parts: [filled(bass), drums] })])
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

it('担当を写すとき、空きに入った印は写さない', () => {
  expect(copiedParts([filled(bass), drums, { instrument: 'vocal', player: '' }])).toEqual([bass, drums, { instrument: 'vocal', player: '' }])
})

describe('担当に入る・外れる', () => {
  const songs = [song('曲A', { parts: [bass] }), song('曲B', { parts: [{ instrument: 'drums', player: '' }] })]

  it('選んだ曲にだけ足す。名前の空いた同じ楽器の担当があれば、そこに入る', () => {
    expect(joinPart(songs, { index: 0, title: '曲A' }, 'bass', '花子')).toEqual([song('曲A', { parts: [bass, { instrument: 'bass', player: '花子' }] }), songs[1]])
    expect(joinPart(songs, { index: 1, title: '曲B' }, 'drums', '花子')[1].parts).toEqual([filled(drums)])
  })

  it('同じ担当に2回は入れない。31人目は断る', () => {
    expect(() => joinPart(songs, { index: 0, title: '曲A' }, 'bass', '太郎')).toThrow('もう担当に入っています')
    const full = [song('曲', { parts: Array.from({ length: 30 }, (_, i) => ({ instrument: 'chorus', player: `人${i}` })) })]
    expect(() => joinPart(full, { index: 0, title: '曲' }, 'bass', '太郎')).toThrow('30人まで')
    // 空いている枠に入るなら、人数は増えない
    const vacant = [song('曲', { parts: [...full[0].parts.slice(1), { instrument: 'bass', player: '' }] })]
    expect(joinPart(vacant, { index: 0, title: '曲' }, 'bass', '太郎')[0].parts.at(-1)).toEqual(filled(bass))
  })

  it('曲の順番か題名が、画面を開いたときと違えば断る。別の曲の担当を変えない', () => {
    for (const ref of [{ index: 0, title: '曲B' }, { index: 5, title: '曲A' }, { index: NaN, title: '曲A' }, { index: 'length' } as never, null as never]) expect(() => joinPart(songs, ref, 'bass', '花子')).toThrow('課題曲が変わっています')
    expect(() => leavePart(songs, { index: 1, title: '曲A' }, 'bass', '太郎')).toThrow('課題曲が変わっています')
    expect(() => joinPart([], { index: 0, title: '曲A' }, 'bass', '花子')).toThrow('課題曲が消されています')
    expect(() => joinPart(songs, { index: -1, title: '' }, 'bass', '花子')).toThrow('曲を選んでください')
  })

  it('自分の、選んだ楽器の担当だけを外す', () => {
    const both = [song('曲', { parts: [bass, drums, { instrument: 'vocal', player: '太郎' }] })]
    expect(leavePart(both, { index: 0, title: '曲' }, 'bass', '太郎')[0].parts).toEqual([drums, { instrument: 'vocal', player: '太郎' }])
    expect(() => leavePart(both, { index: 0, title: '曲' }, 'drums', '太郎')).toThrow('この担当は外れています')
  })

  it('空いている担当に入って外れると、入る前に戻る。次の人が、そこに入れる。自分で足した担当は、外れると消える', () => {
    const ref = { index: 1, title: '曲B' }
    const joined = joinPart(songs, ref, 'drums', '花子')
    const left = leavePart(joined, ref, 'drums', '花子')
    expect(left).toEqual(songs)
    expect(leavePart(joinPart(left, ref, 'drums', '太郎'), ref, 'drums', '太郎')).toEqual(songs)
    // 保存して読み直しても同じ
    expect(leavePart(parseSongs(JSON.stringify(joined)), ref, 'drums', '花子')).toEqual(songs)
    expect(leavePart(joinPart(songs, ref, 'bass', '花子'), ref, 'bass', '花子')).toEqual(songs)
    // 同じ担当が2つあるときは、空きだった分だけを残す
    expect(leavePart([song('曲', { parts: [filled(bass), bass] })], { index: 0, title: '曲' }, 'bass', '太郎')[0].parts).toEqual([{ instrument: 'bass', player: '' }])
  })

  it('楽器が名前で入っている担当（以前のデータ）でも、同じ楽器の空きに入る。2回は入れない', () => {
    const saved = JSON.stringify([{ title: '曲', parts: [{ instrument: 'ドラム', player: '' }, { instrument: 'ベース', player: '太郎' }] }])
    const joined = joinPart(parseSongs(saved), { index: 0, title: '曲' }, 'drums', '花子')
    expect(joined[0].parts).toEqual([filled(drums), bass])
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

describe('renamePlayer（メンバーが名前を変えたときの担当）', () => {
  const songs = (...parts: SongPart[]) => [song('曲A', { parts })]

  it('前の名前の担当だけを、新しい名前にする。空白や全角・半角だけが違う担当も変え、名字だけの担当は変えない', () => {
    const before = songs(filled({ instrument: 'drums', player: '佐藤 健' }), { instrument: 'bass', player: '佐藤健' }, { instrument: 'vocal', player: '佐藤' }, { instrument: 'piano', player: '' })
    expect(renamePlayer(before, '佐藤 健', '山田 健')).toEqual(songs(filled({ instrument: 'drums', player: '山田 健' }), { instrument: 'bass', player: '山田 健' }, { instrument: 'vocal', player: '佐藤' }, { instrument: 'piano', player: '' }))
  })

  it('空白だけを直したときも、新しい書き方にそろえる。当てはまる担当が無ければ null', () => {
    expect(renamePlayer(songs({ instrument: 'bass', player: '佐藤健' }), '佐藤健', '佐藤 健')).toEqual(songs({ instrument: 'bass', player: '佐藤 健' }))
    expect(renamePlayer(songs({ instrument: 'bass', player: '佐藤 健' }), '佐藤健', '佐藤 健')).toBeNull()
    expect(renamePlayer(songs({ instrument: 'bass', player: '鈴木' }, { instrument: 'drums', player: '' }), '佐藤健', '山田健')).toBeNull()
  })

  it('新しい名前で同じ楽器にもう入っていれば、2つにしない。空きに入った担当なら、空きに戻す', () => {
    const joined = { instrument: 'vocal', player: '佐藤健' }
    expect(renamePlayer(songs(joined, { instrument: 'vocal', player: 'Ken' }, { instrument: 'bass', player: 'Ken' }), 'Ken', '佐藤健')).toEqual(songs(joined, { instrument: 'bass', player: '佐藤健' }))
    expect(renamePlayer(songs(joined, filled({ instrument: 'vocal', player: 'Ken' })), 'Ken', '佐藤健')).toEqual(songs(joined, { instrument: 'vocal', player: '' }))
    // 前の名前が、書き方だけ違う形で2つ並んでいた
    expect(renamePlayer(songs(joined, { instrument: 'vocal', player: '佐藤 健' }), '佐藤健', '山田健')).toEqual(songs({ instrument: 'vocal', player: '山田健' }))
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
    const kept = [{ key: 3, ...song('曲A', { parts: [filled(bass), { instrument: '', player: '' }] }), was: '曲', keepsVideos: true }, { key: 5, ...song(''), extra: 1 }]
    expect(parseSongRows(JSON.parse(JSON.stringify(kept)))).toEqual([
      { ...kept[0], key: 0 },
      { ...song(''), key: 1 },
    ])
    expect(parseSongRows([])).toEqual([])
  })

  it('開いたときの担当（opened）も読む。形が違えば、足した行と同じに扱う', () => {
    const opened = { index: 2, total: 3, parts: [filled(bass), drums] }
    const rows = [
      { ...song('曲A'), opened: { ...opened, extra: 1 } },
      { ...song('曲B'), opened: { index: '0', total: 3, parts: [] } },
      { ...song('曲C'), opened: { index: 0, total: 3, parts: [{ instrument: 'bass' }] } },
      { ...song('曲D'), opened: { index: 0, parts: [] } },
    ]
    expect(parseSongRows(JSON.parse(JSON.stringify(rows)))).toEqual([{ ...song('曲A'), key: 0, opened }, { ...song('曲B'), key: 1 }, { ...song('曲C'), key: 2 }, { ...song('曲D'), key: 3 }])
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

describe('withMemberChanges（編集画面を開いている間に、メンバーが入った・外れた担当を重ねる）', () => {
  const vocal = { instrument: 'vocal', player: '次郎' }
  const vacant = { instrument: 'bass', player: '' }
  /** 編集画面から届く1行。parts は管理者の入力、opened は開いたときの担当 */
  const sent = (title: string, parts: Song['parts'], index: number, openedParts: Song['parts'], total = 1) => ({ ...song(title, { parts }), opened: { index, total, parts: openedParts } })
  const partsOf = (rows: unknown[] | null) => (rows as Song[]).map((row) => row.parts)

  it('開いたあとに入った人を足し、外れた人を外す。管理者が直したほかの所は、そのまま', () => {
    const current = [song('曲A', { parts: [vocal, bass] }), song('曲B', { parts: [] })]
    const rows = [sent('曲A（直した題名）', [vocal], 0, [vocal], 2), sent('曲B', [drums], 1, [drums], 2), { ...song('足した曲', { parts: [vocal] }) }]
    const merged = withMemberChanges(JSON.stringify(rows), current)
    expect(partsOf(merged)).toEqual([[vocal, bass], [], [vocal]])
    expect(merged?.[0]).toMatchObject({ title: '曲A（直した題名）' })
  })

  it('並べ替えていても、開いたときの順番で、もとの曲を見つける', () => {
    const current = [song('曲A', { parts: [bass] }), song('曲B')]
    expect(partsOf(withMemberChanges([sent('曲B', [], 1, [], 2), sent('曲A', [], 0, [], 2)], current))).toEqual([[], [bass]])
  })

  it('名前の入っていない同じ楽器の担当があれば、そこに入れる。管理者が同じ人を入れていたら、増やさない', () => {
    const current = [song('曲A', { parts: [bass] })]
    expect(partsOf(withMemberChanges([sent('曲A', [vocal, vacant], 0, [vacant])], current))).toEqual([[vocal, filled(bass)]])
    expect(partsOf(withMemberChanges([sent('曲A', [bass], 0, [])], current))).toEqual([[bass]])
  })

  it('空いている担当に入っていた人が外れたら、空きに戻す。そこに別の人が入っていたら、その人を入れる', () => {
    const row = sent('曲A', [vocal, filled(bass)], 0, [filled(bass)])
    expect(partsOf(withMemberChanges([row], [song('曲A', { parts: [vacant] })]))).toEqual([[vocal, vacant]])
    const next = filled({ instrument: 'bass', player: '花子' })
    expect(partsOf(withMemberChanges([row], [song('曲A', { parts: [next] })]))).toEqual([[vocal, next]])
    // 自分で足した担当から外れた人は、空きを残さない
    expect(partsOf(withMemberChanges([sent('曲A', [vocal, bass], 0, [bass])], [song('曲A')]))).toEqual([[vocal]])
    // 管理者がその担当を消していたら、戻さない
    expect(partsOf(withMemberChanges([sent('曲A', [vocal], 0, [filled(bass)])], [song('曲A', { parts: [vacant] })]))).toEqual([[vocal]])
  })

  it('空きが残っていない所へ足す人には、空きに入った印を付けない（外れたときに、いらない空きを残さない）', () => {
    const current = [song('曲A', { parts: [filled(bass)] })]
    const other = { instrument: 'bass', player: '花子' }
    // 管理者が、空きを消した・別の人で埋めた
    expect(partsOf(withMemberChanges([sent('曲A', [], 0, [vacant])], current))).toEqual([[bass]])
    expect(partsOf(withMemberChanges([sent('曲A', [other], 0, [vacant])], current))).toEqual([[other, bass]])
  })

  it('管理者が担当に触っていなければ、いまの担当をそのまま残す（空きの数も変えない）', () => {
    const [hanako, jiro] = [drums, { instrument: 'drums', player: '次郎' }]
    const row = (opened: SongPart[]) => sent('曲A（直した）', opened, 0, opened)
    // 次郎が足してから、空きに入っていた花子が外れた
    const left = [{ instrument: 'drums', player: '' }, jiro]
    expect(partsOf(withMemberChanges([row([filled(hanako)])], [song('曲A', { parts: left })]))).toEqual([left])
    // 2人とも外れてから、花子が空きに入り直した
    expect(partsOf(withMemberChanges([row([filled(jiro), hanako])], [song('曲A', { parts: [filled(hanako)] })]))).toEqual([[filled(hanako)]])
  })

  it('管理者が外した・直した担当は、管理者の入力のまま。開いたあとに変わっていなければ、何も足さない', () => {
    const current = [song('曲A', { parts: [vocal, bass] })]
    expect(partsOf(withMemberChanges([sent('曲A', [bass], 0, [vocal, bass])], current))).toEqual([[bass]])
    // 管理者が楽器を直した人が、その間に外れた。直した担当は消さない
    expect(partsOf(withMemberChanges([sent('曲A', [{ ...bass, instrument: 'guitar' }], 0, [bass])], [song('曲A')]))).toEqual([[{ ...bass, instrument: 'guitar' }]])
  })

  it('管理者の入力は、保存するときと同じ形にそろえてから重ねる（同じ担当を2つにしない）', () => {
    const current = [song('曲A', { parts: [bass] })]
    // 「その他」に「ベース」と書いた・名前の終わりに空白がある
    expect(partsOf(withMemberChanges([sent('曲A', [{ instrument: 'ベース', player: '太郎 ' }], 0, [])], current))).toEqual([[bass]])
    expect(partsOf(withMemberChanges([sent('曲A', [{ instrument: 'ベース', player: '' }], 0, [])], current))).toEqual([[filled(bass)]])
    // 半角カナ・印つきで書いた楽器も、保存するときは同じ値になる
    for (const instrument of ['ﾍﾞｰｽ', '🎸ベース']) {
      expect(partsOf(withMemberChanges([sent('曲A', [{ instrument, player: '太郎' }], 0, [])], current))).toEqual([[bass]])
      expect(partsOf(withMemberChanges([sent('曲A', [{ instrument, player: '' }], 0, [])], current))).toEqual([[filled(bass)]])
    }
    // 一覧に無い楽器も同じ。以前のデータに残る書き方（半角カナ）で入っている担当が外れたことにも、気づける
    const tambourine = { instrument: 'タンバリン', player: '太郎' }
    expect(partsOf(withMemberChanges([sent('曲A', [{ instrument: 'ﾀﾝﾊﾞﾘﾝ', player: '太郎' }], 0, [])], [song('曲A', { parts: [tambourine] })]))).toEqual([[tambourine]])
    expect(partsOf(withMemberChanges([sent('曲A', [tambourine], 0, [{ instrument: 'ﾀﾝﾊﾞﾘﾝ', player: '太郎' }])], [song('曲A')]))).toEqual([[]])
  })

  it('以前のデータの担当（保存できない書き方）が残っていても、管理者が直した・消した担当は、そのまま保存できる', () => {
    // 半角カナのまま残っている担当を、管理者が消した。いまの担当も同じ形にそろえて比べるので、戻らない
    const old = { instrument: 'ﾀﾝﾊﾞﾘﾝ', player: '太郎' }
    expect(partsOf(withMemberChanges([sent('曲A', [], 0, [old])], [song('曲A', { parts: [old] })]))).toEqual([[]])
    // 21文字の楽器（いまは保存できない長さ）を、管理者がベースに直した。そろえられない値は、そのまま比べる
    const long = { instrument: 'あ'.repeat(21), player: '太郎' }
    expect(partsOf(withMemberChanges([sent('曲A', [bass], 0, [long])], [song('曲A', { parts: [long] })]))).toEqual([[bass]])
  })

  it('曲名も資料も担当も空にした行（曲ごと消した）には、入った担当を重ねない', () => {
    const current = [song('曲A', { parts: [vocal] })]
    expect(partsOf(withMemberChanges([sent('', [], 0, [])], current))).toEqual([[]])
    expect(partsOf(withMemberChanges([sent(' ', [], 0, [vocal])], current))).toEqual([[]])
    // 曲名か、空き枠を残していれば、重ねる
    expect(partsOf(withMemberChanges([sent('曲A', [], 0, [])], current))).toEqual([[vocal]])
    expect(partsOf(withMemberChanges([sent('', [{ instrument: 'bass', player: '' }], 0, [])], current))).toEqual([[{ instrument: 'bass', player: '' }, vocal]])
  })

  it('同じ担当が2つあるときは、数も見る', () => {
    expect(partsOf(withMemberChanges([sent('曲A', [vocal, bass, bass], 0, [bass, bass])], [song('曲A', { parts: [bass] })]))).toEqual([[vocal, bass]])
    expect(partsOf(withMemberChanges([sent('曲A', [vocal, bass], 0, [bass])], [song('曲A', { parts: [bass, bass] })]))).toEqual([[vocal, bass]])
  })

  it('もとの曲が見つからない行と、担当の形が違う行は、そのまま返す', () => {
    const odd = { ...sent('曲A', [], 0, []), parts: 'x' }
    expect(withMemberChanges([sent('曲Z', [vocal], 5, []), odd], [song('曲A', { parts: [bass] })])).toEqual([sent('曲Z', [vocal], 5, []), odd])
  })

  it('曲名も資料も無い曲から担当がいなくなって、曲の数が変わっていたら、重ねない（うしろの曲と取り違えない）', () => {
    // 開いたときは [（曲名なし）, 曲B, 曲C]。1曲目のただ1人の担当が外れると、読むときに1曲目が落ちる
    const stored = [song('', { parts: [] }), song('曲B', { parts: [bass] }), song('曲C', { parts: [drums] })]
    const current = parseSongs(JSON.stringify(stored))
    expect(titles(current)).toEqual(['曲B', '曲C'])
    const rows = [sent('', [vocal], 0, [vocal], 3), sent('曲B', [bass], 1, [bass], 3), sent('曲C', [drums], 2, [drums], 3)]
    expect(withMemberChanges(rows, current)).toBeNull()
    // 数が同じなら重ねる
    expect(partsOf(withMemberChanges(rows.slice(1).map((row, index) => ({ ...row, opened: { ...row.opened, index, total: 2 } })), current))).toEqual([[bass], [drums]])
  })

  it.each([
    ['opened の付いた行が無い', [song('曲A')]],
    ['opened の形が違う', [{ ...song('曲A'), opened: { index: 0 } }]],
    ['opened に課題曲の数が無い', [{ ...song('曲A'), opened: { index: 0, parts: [] } }]],
    ['JSON でない', '{'],
    ['並びでない', '{}'],
    ['無い', undefined],
  ])('開いたときの担当が分からなければ、重ねない（null）: %s', (_label, raw) => {
    expect(withMemberChanges(raw, [song('曲A', { parts: [bass] })])).toBeNull()
  })
})

describe('scheduleVersion（予定の版）', () => {
  const at = new Date('2027-03-01T03:00:00.000Z')

  it('課題曲が無ければ、更新時刻だけ。あれば、空白のあとに担当の印が付く', () => {
    expect(scheduleVersion(at, [])).toBe('2027-03-01T03:00:00.000Z')
    expect(scheduleVersion(at, [song('曲A')])).toMatch(/^2027-03-01T03:00:00\.000Z [0-9a-z]+$/)
  })

  it('担当が変わると変わる。担当が同じなら、題名を直しても変わらない（題名は、更新時刻で見分ける）', () => {
    const version = scheduleVersion(at, [song('曲A', { parts: [bass] }), song('曲B')])
    expect(scheduleVersion(at, [song('曲A（直した）', { parts: [bass] }), song('曲B')])).toBe(version)
    expect(scheduleVersion(at, [song('曲A', { parts: [bass, drums] }), song('曲B')])).not.toBe(version)
    expect(scheduleVersion(at, [song('曲A'), song('曲B', { parts: [bass] })])).not.toBe(version)
    expect(scheduleVersion(at, [song('曲A', { parts: [{ ...bass, player: '' }] }), song('曲B')])).not.toBe(version)
    expect(scheduleVersion(new Date(at.getTime() + 1), [song('曲A', { parts: [bass] }), song('曲B')])).not.toBe(version)
  })
})
