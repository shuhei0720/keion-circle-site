// ローカル開発・E2E 用の、Apple の曲の検索（iTunes Search API）の代役。曲名の候補を試すのに使う（scripts/dev-storage.js から使う）。
//   GET /music/search?term=<曲名の途中>
// 実在しない曲だけを返す。本物と同じく、読みがなの途中でも見つかり、カラオケなどの要らない曲も混ざる。

/** [曲名, 読み, アーティスト, 長さ（秒）] */
const SONGS = [
  ['放課後リフレイン', 'ほうかごりふれいん', '架空バンド', 245],
  ['放課後リフレイン (Live at 架空ホール)', 'ほうかごりふれいん', '架空バンド', 290],
  ['放課後リフレイン (カラオケ)', 'ほうかごりふれいん', 'カラオケ工房', 245],
  ['放課後のチャイム', 'ほうかごのちゃいむ', '見本の三人組', 201],
  ['夜明けのコード', 'よあけのこーど', '見本の三人組', 268],
  ['夏の終わりの歌', 'なつのおわりのうた', '架空バンド', 312],
]
/** この言葉では、混んでいるときの本物と同じく断る */
const REFUSED = 'ことわる'

/** @param {URL} url */
export function searchDevMusic(url) {
  const term = (url.searchParams.get('term') ?? '').toLowerCase()
  if (term.includes(REFUSED)) return { status: 403, body: '' }
  const results = SONGS.filter(([title, reading, artist]) => [title, reading, artist].some((text) => text.toLowerCase().includes(term))).map(([trackName, , artistName, seconds]) => ({
    wrapperType: 'track',
    trackName,
    artistName,
    collectionName: '見本のアルバム',
    trackTimeMillis: seconds * 1000,
  }))
  return { status: 200, body: JSON.stringify({ resultCount: results.length, results }) }
}
