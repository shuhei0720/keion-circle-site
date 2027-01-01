// 活動報告の本文から、一覧に出す内容を取り出す純粋関数。
//
// 報告は「📅 日時: …」「📍 場所: …」「👥 参加メンバー」「📝 当日の様子」のような見出しで書かれている（report-template.logic.ts。前の報告は見出しが少し違う）。
// 先頭から切り取ると、題名・日時・地図の URL だけで終わってしまうので、開催日と場所を分け、活動の内容だけを抜粋にする。

type PostDigest = {
  /** 開催した日時と場所（本文に書かれている場合だけ） */
  facts: string[]
  /** 何をしたか（1行にまとめたもの） */
  text: string
}

/** songs は前の書き方の「♪ 課題曲 1」（1曲ずつ見出しがある）、setlist は「🎵 練習した曲」（曲名が並ぶ） */
type Section = 'date' | 'place' | 'people' | 'songs' | 'setlist' | 'body'

const RULE = /^[━─=＝ー\-*＿_]{3,}$/
const URLS = /https?:\/\/\S+/g
const MARKED_HEADING = /^(?:[\p{Extended_Pictographic}♪■●◆▼【]\uFE0F?\uFE0E?)\s*(.{1,24})$/u
const LABEL = /^(日時|日程|場所|会場|参加(?:メンバー|者)?|課題曲\s*\d*|活動内容|内容)\s*[:：]\s*(.*)$/
/** 「📅 日時: …」の絵文字。「日時: …」と同じに読む */
const LABEL_ICON = /^(?:📅|📍)\s*(?=(?:日時|場所)\s*[:：])/u

const LISTED = /^(\d+\.|・)\s*/
/** 並んだ曲名の終わり。前の報告は、見出しの前に区切り線がある */
const SETLIST_END = /^([━─=＝ー\-*＿_]{3,}|\S*\s*(当日の様子|次回に向けて))$/

function sectionOf(name: string): Section {
  if (/^(日時|日程)/.test(name)) return 'date'
  if (/^(場所|会場)/.test(name)) return 'place'
  if (/^参加/.test(name)) return 'people'
  if (/^課題曲/.test(name)) return 'songs'
  if (/^((練習|演奏)した)?曲$/.test(name)) return 'setlist'
  return 'body'
}

export function digestPost(content: string | null | undefined): PostDigest {
  let date = ''
  let place = ''
  const songs: string[] = []
  let songsLabel = '課題曲'
  /** 番号の付いた曲名の字下げ。これより深い行と、字下げして絵文字で始まる行（「  🎤 さくら」）は、その曲の担当 */
  let songIndent = Infinity
  const body: string[] = []
  // いま読んでいる見出し、その中身をもう読んだか、見出しのあとに空行があったか
  const at: { section: Section; filled: boolean; gap: boolean } = { section: 'body', filled: false, gap: false }

  function take(line: string) {
    // URL だけの行（場所の下の地図など）は省く。文の途中の URL は長いので、「リンク」と書く
    const value = line.replace(URLS, at.section === 'body' && line.replace(URLS, '').trim() ? 'リンク' : '').trim()
    if (!value) return
    at.filled = true
    if (at.section === 'date') date ||= value
    else if (at.section === 'place') place ||= value
    else if (at.section === 'songs') {
      const song = /^曲名\s*[:：]\s*(.+)$/.exec(value)
      if (song) songs.push(song[1])
    } else if (at.section === 'setlist') songs.push(...[value.replace(LISTED, '')].filter(Boolean))
    else if (at.section === 'body') body.push(value)
  }
  function open(section: Section) {
    at.section = section
    at.filled = false
    at.gap = false
  }

  const lines = (content ?? '').split('\n')
  // 先に1回だけ探す。行ごとに下の行を全部見ると、長い本文でとても遅くなる
  const setlistEnd = lines.findLastIndex((line) => SETLIST_END.test(line.trim()))
  for (const [index, raw] of lines.entries()) {
    const line = raw.replace(/^#+\s*/, '').trim().replace(LABEL_ICON, '')
    if (RULE.test(line)) {
      open('body')
      continue
    }
    if (!line) {
      // 日時・場所・参加メンバーは、書かれたあとの空行で終わる（課題曲は、1曲の中に空行がある。並んだ曲名は、途中を消した跡に空行が残る）
      if (at.filled && at.section !== 'songs' && at.section !== 'setlist') open('body')
      at.gap = true
      continue
    }
    if (at.section === 'setlist') {
      const indent = raw.search(/\S/)
      if (LISTED.test(line)) songIndent = indent
      else if (indent > songIndent || (indent > 0 && /^\p{Extended_Pictographic}/u.test(line))) continue
      // 番号の無い行は、下に「当日の様子」があれば曲名、無ければ曲のあとに続けて書いた文章
      if (at.gap && !LISTED.test(line) && index > setlistEnd) open('body')
    }
    const label = LABEL.exec(line)
    const heading = label ? null : MARKED_HEADING.exec(line)
    if (label) {
      open(sectionOf(label[1]))
      // 「課題曲1: 曲名（担当）」の形は、曲名だけを取り出す
      if (at.section === 'songs') songs.push(...[label[2].replace(/（.*$/, '').trim()].filter(Boolean))
      else take(label[2])
      // 1行で書かれているので、次の行からは本文に戻る
      if (label[2]) open('body')
    } else if (heading) {
      open(sectionOf(heading[1]))
      if (at.section === 'setlist') {
        songsLabel = heading[1]
        songIndent = Infinity
      }
    } else if (!(at.section === 'body' && body.length === 0 && /活動報告$/.test(line))) {
      take(line)
    }
  }

  return {
    facts: [date, place].filter(Boolean),
    text: body.length > 0 ? body.join(' ').replace(/\s+/g, ' ') : songs.length > 0 ? `${songsLabel}: ${songs.join('、')}` : '',
  }
}

/** 一覧やお知らせメールに出す、短い抜粋を作る。活動の内容が書かれていなければ、開催日と場所にする */
export function excerpt(content: string | null | undefined, max = 110): string {
  const { text, facts } = digestPost(content)
  // 絵文字の途中で切れないように、文字単位で数える
  const chars = [...(text || facts.join(' ・ '))]
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('')
}

/** 一覧に並べる写真・動画の数。これより多い分は、最後の1枚に「+N」と重ねる */
const ALBUM_TILES = 5

type AlbumTile = { kind: 'photo' | 'video'; url: string }

/** 一覧に出す写真と動画を選ぶ（写真が先、動画の静止画が後） */
export function albumTiles(images: string[], posterUrls: string[]): { tiles: AlbumTile[]; rest: number } {
  const all: AlbumTile[] = [...images.map((url) => ({ kind: 'photo' as const, url })), ...posterUrls.map((url) => ({ kind: 'video' as const, url }))]
  const tiles = all.slice(0, ALBUM_TILES)
  return { tiles, rest: all.length - tiles.length }
}
