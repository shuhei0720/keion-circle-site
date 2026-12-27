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

/** 一致した所と、その前後の文 */
export type PostMatch = { label: string; before: string; hit: string; after: string }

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

/** 一致した所を、前後の文と一緒に抜き出す */
function matchIn({ label, text, plain }: Place, word: string): PostMatch {
  const start = plain.indexOf(word)
  const [at, end] = [skipLetters(text, start), skipLetters(text, start + word.length - 1) + 1]
  // 文字単位で数えて、絵文字の途中で切らない。絵文字は長さが2なので、倍の長さまで見れば足りる
  const [head, tail] = [[...text.slice(Math.max(0, at - BEFORE * 2 - 1), at)], [...text.slice(end, end + AFTER * 2 + 1)]]
  return {
    label,
    before: (head.length > BEFORE ? '…' : '') + head.slice(-BEFORE).join(''),
    hit: text.slice(at, end),
    after: tail.slice(0, AFTER).join('') + (tail.length > AFTER ? '…' : ''),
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
 * すべてのことばを含む報告を選ぶ。題名のほかで一致したものには、どこに書いてあったかを付ける（1つのことばにつき1か所）
 * @param limit 返す数。total は、見つかった全部の数
 */
export function searchPosts(posts: SearchablePost[], query: string, limit: number): { hits: PostHit[]; total: number } {
  const words = searchWords(query)
  if (words.length === 0) return { hits: [], total: 0 }
  const found = posts
    .map((post) => ({ post, title: toPlace('題名', post.title), places: placesOf(post) }))
    .filter(({ title, places }) => words.every((word) => [title, ...places].some(({ plain }) => plain.includes(word))))
  const hits = found.slice(0, limit).map(({ post: { id, title, createdAt }, title: { plain }, places }) => {
    const matches = new Map<string, PostMatch>()
    for (const word of words) {
      const place = plain.includes(word) ? undefined : places.find((candidate) => candidate.plain.includes(word))
      if (!place) continue
      const match = matchIn(place, word)
      matches.set([match.label, match.before, match.hit].join('\n'), match)
    }
    return { id, title, createdAt, matches: [...matches.values()] }
  })
  return { hits, total: found.length }
}
