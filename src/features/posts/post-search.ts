// 活動報告を、ことばで探す純粋関数。
import { evenWidth, searchText, searchWords } from '@/lib/text'

/** 探す対象になる報告。songs・places・schedules は、もとの予定に書いてあるもの */
export type SearchablePost = {
  id: string
  title: string
  content: string
  createdAt: Date
  people: string[]
  schedules: string[]
  places: string[]
  songs: string[]
}

/** 文の一部。hit は、探したことばと一致した所 */
export type MatchPart = { text: string; hit: boolean }

/** 一致した所と、その前後の文。after の中でほかのことばも一致していれば、afterParts で分けて出せる */
export type PostMatch = { label: string; before: string; hit: string; after: string; afterParts: MatchPart[] }

export type PostHit = Pick<SearchablePost, 'id' | 'title' | 'createdAt'> & { matches: PostMatch[] }

const BEFORE = 16
const AFTER = 40

/** 見比べる所。plain は、空白を除いて見比べる形にしたもの（「山田 太郎」を「山田太郎」でも探せるように） */
type Place = { label: string; text: string; plain: string }

function toPlace(label: string, value: string): Place {
  const text = evenWidth(value).replace(/\s+/g, ' ')
  return { label, text, plain: searchText(text).replaceAll(' ', '') }
}

/** 空白を数えないで count 文字進んだ位置 */
function skipLetters(text: string, count: number): number {
  let at = 0
  for (let rest = count; at < text.length; at++) if (text[at] !== ' ' && rest-- === 0) break
  return at
}

/** 一致した所の、もとの文での位置（始まりと、終わりの次） */
type Range = [at: number, end: number]

/** 結果の1行。ranges は、前から順に並び、重ならない */
type Line = { place: Place; ranges: Range[] }

function rangeOf({ text, plain }: Place, word: string): Range {
  const start = plain.indexOf(word)
  return [skipLetters(text, start), skipLetters(text, start + word.length - 1) + 1]
}

/** 一致した所の後ろの文字。文字単位で数えて、絵文字の途中で切らない。絵文字は長さが2なので、倍の長さまで見れば足りる */
const tailOf = (text: string, end: number) => [...text.slice(end, end + AFTER * 2 + 1)]

/** 1行に出す文の、終わりの位置 */
const shownEnd = (text: string, end: number) => end + tailOf(text, end).slice(0, AFTER).join('').length

/** 前から順に並べ、重なる所と続いている所を1つにする */
function joinRanges(ranges: Range[]): Range[] {
  const joined: Range[] = []
  for (const [at, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = joined.at(-1)
    if (last && at <= last[1]) last[1] = Math.max(last[1], end)
    else joined.push([at, end])
  }
  return joined
}

/**
 * 同じ所の一致を、行に分ける。文の順に見て、先頭の一致と一緒に出す文に収まるものは、同じ行に入れる（同じ文を2回出さない）
 * ことばを打った順では分けない。順によって、行のまとまりと印が変わってしまう
 */
function toLines(place: Place, ranges: Range[]): Line[] {
  const lines: Line[] = []
  for (const range of joinRanges(ranges)) {
    const last = lines.at(-1)
    if (last && range[1] <= shownEnd(place.text, last.ranges[0][1])) last.ranges.push(range)
    else lines.push({ place, ranges: [range] })
  }
  return lines
}

/** 一致した所を、前後の文と一緒に抜き出す */
function toMatch({ place: { label, text }, ranges: [[at, end], ...others] }: Line): PostMatch {
  const [head, tail] = [[...text.slice(Math.max(0, at - BEFORE * 2 - 1), at)], tailOf(text, end)]
  const afterParts: MatchPart[] = []
  let from = end
  for (const [otherAt, otherEnd] of others) {
    if (otherAt > from) afterParts.push({ text: text.slice(from, otherAt), hit: false })
    afterParts.push({ text: text.slice(otherAt, otherEnd), hit: true })
    from = otherEnd
  }
  const rest = text.slice(from, shownEnd(text, end)) + (tail.length > AFTER ? '…' : '')
  if (rest) afterParts.push({ text: rest, hit: false })
  return {
    label,
    before: (head.length > BEFORE ? '…' : '') + head.slice(-BEFORE).join(''),
    hit: text.slice(at, end),
    after: afterParts.map((part) => part.text).join(''),
    afterParts,
  }
}

/** 見比べる所を、結果に出したい順に並べる */
const placesOf = (post: SearchablePost): Place[] => [
  ...post.songs.map((song) => toPlace('課題曲', song)),
  ...post.places.map((place) => toPlace('場所', place)),
  ...post.people.map((name) => toPlace('参加', name)),
  toPlace('本文', post.content),
  ...post.schedules.map((name) => toPlace('予定', name)),
]

/**
 * すべてのことばを含む報告を選ぶ。題名のほかで一致したものには、どこに書いてあったかを付ける（1つのことばにつき1か所。近くにあるものは、1行にまとめる。ことばを打った順には左右されない）
 * @param limit 返す数。total は、見つかった全部の数
 */
export function searchPosts(posts: SearchablePost[], query: string, limit: number): { hits: PostHit[]; total: number } {
  const words = searchWords(query)
  if (words.length === 0) return { hits: [], total: 0 }
  const found = posts
    .map((post) => ({ post, title: toPlace('題名', post.title), places: placesOf(post) }))
    .filter(({ title, places }) => words.every((word) => [title, ...places].some(({ plain }) => plain.includes(word))))
  const hits = found.slice(0, limit).map(({ post: { id, title, createdAt }, title: { plain }, places }) => {
    const ranges = new Map<Place, Range[]>()
    for (const word of words) {
      const place = plain.includes(word) ? undefined : places.find((candidate) => candidate.plain.includes(word))
      if (place) ranges.set(place, [...(ranges.get(place) ?? []), rangeOf(place, word)])
    }
    // 出す順は、所の並び（placesOf）と、文の順
    const lines = places.flatMap((place) => toLines(place, ranges.get(place) ?? []))
    return { id, title, createdAt, matches: lines.map(toMatch) }
  })
  return { hits, total: found.length }
}
