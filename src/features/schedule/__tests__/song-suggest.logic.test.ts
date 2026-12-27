import { pickSuggestions } from '../song-suggest.logic'

const track = (trackName: string, artistName: string, more: Record<string, unknown> = {}) => ({ trackName, artistName, collectionName: 'アルバム', trackTimeMillis: 245_400, ...more })

describe('曲の候補を選ぶ', () => {
  it('曲名・アーティスト・長さを取り出す。長さが無いか、欄に入らなければ null', () => {
    expect(pickSuggestions([track(' 春の  歌 ', '架空バンド'), track('夏の歌', '架空バンド', { trackTimeMillis: undefined }), track('長い曲', '架空バンド', { trackTimeMillis: 6_005_000 })])).toEqual([
      { title: '春の 歌', artist: '架空バンド', seconds: 245 },
      { title: '夏の歌', artist: '架空バンド', seconds: null },
      { title: '長い曲', artist: '架空バンド', seconds: null },
    ])
  })

  it('カラオケ・オルゴールなどは除く。曲名・アーティスト・アルバムのどれで分かっても除く', () => {
    const found = pickSuggestions([
      track('春の歌 (カラオケ)', '架空バンド'),
      track('春の歌', 'オルゴール工房'),
      track('春の歌', '歌う人', { collectionName: 'Karaoke Hits' }),
      track('春の歌 (Off Vocal)', '架空バンド'),
      ...['春の歌 (Cover)', '春の歌 [cover ver.]', '春の歌 Piano Cover', '春の歌 covered by 歌う人'].map((title) => track(title, '架空バンド')),
      track('春の歌', '架空バンド'),
    ])
    expect(found).toEqual([{ title: '春の歌', artist: '架空バンド', seconds: 245 }])
  })

  it('題名にたまたま似た字があるだけの曲は、除かない', () => {
    expect(pickSuggestions([track('Discovery', '架空バンド'), track('Undercover', '架空バンド'), track('Recover', '架空バンド'), track('Cover Me', '架空バンド')])).toHaveLength(4)
  })

  it('同じ曲は1つにまとめ、版の名前が付かないものを残す。並びは、先に出てきた順のまま', () => {
    const found = pickSuggestions([track('春の歌 (Live)', '架空バンド'), track('夏の歌', '架空バンド'), track('春の歌 - 2020 Mix', '架空バンド'), track('春の歌', '架空バンド', { trackTimeMillis: 200_000 }), track('春の歌', '架空バンド')])
    expect(found.map(({ title, seconds }) => [title, seconds])).toEqual([
      ['春の歌', 200],
      ['夏の歌', 245],
    ])
  })

  it('版の付いたものしか無ければ、それを出す。題名の全部がかっこの中でも消えない', () => {
    expect(pickSuggestions([track('春の歌 (Live)', '架空バンド'), track('【序曲】', '架空バンド')]).map(({ title }) => title)).toEqual(['春の歌 (Live)', '【序曲】'])
  })

  it('同じ題名でも、アーティストが違えば両方出す。大文字と小文字、全角と半角は同じとみなす', () => {
    expect(pickSuggestions([track('Haru', 'ＢＡＮＤ'), track('HARU', 'band'), track('haru', '別の人')]).map(({ artist }) => artist)).toEqual(['ＢＡＮＤ', '別の人'])
  })

  it('6曲まで。形のおかしいもの・欄に入らない長さのものは飛ばす', () => {
    expect(pickSuggestions(Array.from({ length: 10 }, (_, i) => track(`曲${i}`, '架空バンド')))).toHaveLength(6)
    expect(pickSuggestions([null, 1, {}, track('', '架空バンド'), track('春の歌', ''), track('あ'.repeat(101), '架空バンド'), { trackName: 1, artistName: 2 }])).toEqual([])
    for (const broken of [undefined, null, 'x', {}]) expect(pickSuggestions(broken)).toEqual([])
  })
})
