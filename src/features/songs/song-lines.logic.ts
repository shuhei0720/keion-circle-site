// 貼り付けた文字（表計算ソフトの表や、1行に1曲の文）から、曲の候補を読む（純粋関数）。
import { ValidationError } from '@/lib/errors'
import { evenWidth } from '@/lib/text'
import { MAX_CANDIDATES, parseCandidateInput, parseLength } from './songs.logic'
import type { CandidateInput } from './songs.types'

/** 見出しの行の言葉と、列の意味 */
const COLUMNS: [keyof Parameters<typeof parseCandidateInput>[0], RegExp][] = [
  ['title', /^((候補曲|曲名|題名|タイトル)\s*([(（].*)?|曲)$/],
  ['artist', /アーティスト|バンド|歌手/],
  ['youtubeUrl', /youtube|動画/i],
  ['lyricsUrl', /歌詞/],
  ['length', /時間|長さ/],
]
const isUrl = (cell = '') => /^https?:\/\//i.test(cell)
const hostOf = (url: string) => url.split('/')[2]
const isVideo = (url: string) => /youtu\.?be|nico|vimeo|tiktok|instagram/i.test(hostOf(url))
const isLyrics = (url: string) => /lyric|uta-?(net|map|ten)|musixmatch|genius|kashi/i.test(hostOf(url))
const isWord = (cell = '') => Boolean(cell) && !isUrl(cell) && !parseLength(cell)
// 「1」「1.」「1.0」「①」
const isNumber = (cell = '') => /^\d{1,3}(\.0?)?$/.test(evenWidth(cell))

/**
 * 表計算ソフトは、改行や引用符の入ったセルを "…" で囲む。中の改行で行が分かれないように、囲みを外して1行にする。
 * 中に改行も引用符も無いものは囲みではない（題名の引用符）ので、そのまま残す。「同上」の " は、次の " までにタブがあるので当てはまらない
 */
function unwrapCells(text: string): string {
  return text.replace(/(^|[\t\n])"((?:[^"\t]|"")*)"(?=[\t\r\n]|$)/g, (whole, before: string, cell: string) => {
    const wrapped = cell === '' || (cell.trim() !== '' && /\n|""/.test(cell))
    return wrapped ? before + cell.replaceAll('""', '"').split('\n').map((part) => part.trim()).join(' ').trim() : whole
  })
}

/** 1行を、列に分ける。URL の欄に2つ以上あれば、はじめの1つを使う */
function splitLine(line: string): string[] {
  const cells = line.includes('\t') ? line.split('\t') : line.split(/\s+[/／]\s+/)
  return cells.map((cell) => cell.trim()).map((cell) => (isUrl(cell) ? cell.split(/\s/)[0] : cell))
}

/**
 * 見出しの行なら、列の名前 → 何番目か。見出しでなければ null。
 * 「曲」や「タイトル」という言葉は、種別の欄や曲の題名にもある。見出しの列が2つ以上そろうか、
 * 「曲名」とだけ書いた列があるときに、見出しとみなす
 */
function readHeader(cells: string[], table: boolean, first: boolean): Map<string, number> | null {
  const found = COLUMNS.map(([name, pattern]) => [name, cells.findIndex((cell) => pattern.test(cell) && !isUrl(cell))] as const)
  const columns = new Map(found.filter(([, index]) => index >= 0))
  const title = cells[columns.get('title') ?? -1]
  if (!title || (!first && title === '曲')) return null
  if (columns.size >= 2) return columns
  return title === '曲名' || (first && title !== '曲' && (table || cells.length === 1)) ? columns : null
}

/** 左端が番号の列か */
function hasNumberColumn(rows: string[][]): boolean {
  const numbered = rows.filter(([cell]) => isNumber(cell))
  const others = rows.filter(([cell]) => cell && !isNumber(cell)).length
  // 半々のときは、行の数より大きくない番号のあとに、曲名とアーティストが続いていれば、番号の列とみなす（「39 / 初音の人」のような、数字だけの曲名とまぎれないように）
  return numbered.length > others || (numbered.length === others && numbered.some(([number, title, artist]) => parseInt(evenWidth(number)) <= rows.length && isWord(title) && isWord(artist)))
}

// 文の行のはじめに振った番号。「1. 曲名」「2) 曲名」「③曲名」。番号だけの欄（「2.」）も含む
const LIST_NUMBER = /^(?:([0-9０-９]{1,3})\s*([.．)）])|([①-⑳]))(\s*)/
// 点のすぐあとが数字の行（「2.22才の別れ」「1.5倍速」）。番号か曲名の一部かは、ほかの行を見て決める
const UNSURE_NUMBER = /^[0-9０-９]{1,3}\s*[.．][0-9０-９]/

type ListNumber = {
  number: number
  /** 点のすぐあとが数字で、番号とは決められない */
  unsure: boolean
  /** 点のすぐあとに、空白を置かずに曲名を書いている（「1.曲A」） */
  tight: boolean
  /** 番号だけの欄 */
  alone: boolean
}

function listNumber(cell = ''): ListNumber | null {
  const found = LIST_NUMBER.exec(cell)
  if (!found) return null
  const [whole, digits, mark, circled, space] = found
  const number = digits ? parseInt(evenWidth(digits), 10) : circled.charCodeAt(0) - '①'.charCodeAt(0) + 1
  const alone = whole.length === cell.length
  return { number, unsure: UNSURE_NUMBER.test(cell), tight: !alone && /[.．]/.test(mark ?? '') && space === '', alone }
}

const isListed = (numbers: number[]) => numbers.length >= 2 && numbers.every((number, i) => number === i + 1)

/**
 * 文の行のうち、はじめの番号を外す行を決める。数字で始まる曲名（「2.5次元」）とまぎれないように、2行以上が 1 から順に並ぶときだけ、番号とみなす。
 * 点のすぐあとが数字の行は、番号と決まる行がどれも「1.曲A」の書き方（点のあとに空白を置かない）で、合わせて順に並ぶときだけ、番号とみなす
 * （「1.曲A／2.22才の別れ／3.曲C」は外し、「1.5倍速／2.5次元」「1. 曲A／2. 曲B／3.5センチ」「①曲A／②曲B／3.5センチ」の数字は残す）
 * @param firstCells 表でない行の、1つめの欄
 */
function numberedLines(firstCells: string[]): (cell: string) => boolean {
  const found = firstCells.flatMap((cell) => listNumber(cell) ?? [])
  const sure = found.filter(({ unsure }) => !unsure)
  const titled = sure.filter(({ alone }) => !alone)
  if (titled.length > 0 && titled.every(({ tight }) => tight) && isListed(found.map(({ number }) => number))) return (cell) => listNumber(cell) !== null
  if (isListed(sure.map(({ number }) => number))) return (cell) => listNumber(cell)?.unsure === false
  return () => false
}

/** はじめの番号を外した行。番号だけの欄は、欄ごと外す。外すと曲名と読めなくなる行（「2.4:33」の「4:33」は、長さ）は、外さない */
function withoutListNumber(cells: string[]): string[] {
  const rest = cells[0].replace(LIST_NUMBER, '')
  if (!rest) return cells.slice(1)
  return isWord(rest) ? cells.with(0, rest) : cells
}

/** 見出しの無い行を、位置と形で読む */
function readByShape(cells: string[]) {
  const urls = cells.filter(isUrl)
  const youtubeUrl = urls.find(isVideo) ?? urls.find((url) => !isLyrics(url))
  return {
    title: isWord(cells[0]) ? cells[0] : '',
    artist: isWord(cells[1]) ? cells[1] : '',
    youtubeUrl,
    lyricsUrl: urls.find((url) => url !== youtubeUrl),
    length: cells.find((cell) => parseLength(cell)) ?? '',
  }
}

/** 見出しのある表の行を、列の名前で読む */
function readByHeader(cells: string[], header: Map<string, number>) {
  const at = (name: string) => cells[header.get(name) ?? -1] ?? ''
  const urlAt = (name: string) => (isUrl(at(name)) ? at(name) : '')
  return { title: at('title'), artist: at('artist'), youtubeUrl: urlAt('youtubeUrl'), lyricsUrl: urlAt('lyricsUrl'), length: at('length') }
}

/** 見出しの無い表の行から、曲名より左の列を除く */
function withoutNumber(cells: string[], numbered: boolean): string[] {
  const [first, title, artist] = cells
  // 番号の列に、番号でない言葉（「追加」など）が入っていることもある
  if (numbered && (!first || isNumber(first) || (isWord(title) && isWord(artist)))) return cells.slice(1)
  return cells.slice(Math.max(0, cells.findIndex(Boolean)))
}

/**
 * 貼り付けた文字から、候補をまとめて読む。1行に1曲。
 * 表計算ソフトから写したもの（タブ区切り）と、「曲名 / アーティスト / URL」を読む。
 * 見出しの行があれば、列の名前で読む。無ければ、番号の列のあとの1つめを曲名、2つめをアーティストとし、URL と長さは形で見分ける。
 * 文の行に 1 から順に振った番号（「1. 曲名」）は、曲名に入れない
 * （空の列をつめると、推薦者や担当の名前がアーティストに入ってしまうので、つめない）
 */
export function parseSongLines(text: string): CandidateInput[] {
  const lines = (text.includes('\t') ? unwrapCells(text) : text).split(/\r?\n/)
  // 長い空白の続く行は、区切りを探すだけで時間がかかる
  const long = lines.findIndex((line) => line.length > 3000)
  if (long >= 0) throw new ValidationError(`${long + 1}行目が長すぎます`)

  const rows = lines.map((line) => ({ table: line.includes('\t'), cells: splitLine(line) }))
  const numbered = hasNumberColumn(rows.flatMap(({ table, cells }) => (table ? [cells] : [])))
  const isNumbered = numberedLines(rows.flatMap(({ table, cells }) => (table ? [] : [cells[0]])))
  const songs: CandidateInput[] = []
  let header: Map<string, number> | null = null
  for (const [index, { table, cells }] of rows.entries()) {
    const heading = readHeader(cells, table, songs.length === 0 && !header)
    if (heading) {
      header = table ? heading : null
      continue
    }
    const plain = isNumbered(cells[0]) ? withoutListNumber(cells) : cells
    const row = table && header ? readByHeader(cells, header) : readByShape(table ? withoutNumber(cells, numbered) : plain)
    if (!row.title) continue
    if (songs.length >= MAX_CANDIDATES) throw new ValidationError(`一度に足せるのは${MAX_CANDIDATES}曲までです`)
    try {
      songs.push(parseCandidateInput({ ...row, length: parseLength(row.length) ? row.length : '', note: '' }))
    } catch (err) {
      throw err instanceof ValidationError ? new ValidationError(`${index + 1}行目: ${err.message}`) : err
    }
  }
  return songs
}
