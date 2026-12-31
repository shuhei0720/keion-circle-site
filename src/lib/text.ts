/** 先頭から max 文字まで。絵文字の途中では切らない（片割れが残ると、文字が化けたり、URL を作れずに止まったりする） */
export function cutText(text: string, max: number): string {
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
}

/** 1行の項目（題名・場所など）の値にする。改行などの見えない文字は空白にする（メールの件名やコピーする文面が崩れる） */
export function oneLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim() : ''
}

// 重ねる記号（濁点・アクセントなど）。半角の濁点と半濁点は、幅をそろえると重ねる記号に変わるので、同じに数える
const MARK = /[\p{M}\uFF9E\uFF9F]/u
const MAX_MARKS = 16
// 続きすぎた所があるか。数を決めて探すので、どれだけ長い並びでも、すぐに終わる（「1個以上」で探すと、数百万個の並びで止まる）
const TOO_MANY_MARKS = new RegExp(`(?:${MARK.source}){${MAX_MARKS + 1}}`, 'u')

/** 重ねる記号が続きすぎた所は、MAX_MARKS 個までにする */
function cutMarks(text: string): string {
  if (!TOO_MANY_MARKS.test(text)) return text
  let cut = ''
  let run = 0
  for (const char of text) {
    run = MARK.test(char) ? run + 1 : 0
    if (run <= MAX_MARKS) cut += char
  }
  return cut
}

/**
 * 文字の幅の違い（全角と半角）をそろえる。
 * 重ねる記号が何万個も続く文字は、そろえるのに長さの2乗の時間がかかる（8万字で数秒）。続きすぎた分は、先に捨てる。
 * そろえると記号が増える文字があるので、そろえたあとにも捨てる（2回通しても、結果が変わらないように）
 */
// eslint-disable-next-line no-restricted-syntax -- ここだけが、じかに呼んでよい場所
export const evenWidth = (text: string) => cutMarks(cutMarks(text).normalize('NFKC'))

/** 探すときに見比べる形。全角と半角、大文字と小文字、ひらがなとカタカナ、2種類ある波線の違いを無視する。長さは evenWidth と同じ */
export function searchText(text: string): string {
  return evenWidth(text)
    .replaceAll('〜', '~')
    // 小文字にすると2文字に増える、ただ1つの文字
    .replaceAll('İ', 'I')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
}

const MAX_SEARCH_WORDS = 10

/** 探すことばを、空白で分けて、見比べる形にする。同じことばは1つにまとめる（ことばの数だけ、見比べる時間がかかる） */
export const searchWords = (query: string): string[] => [...new Set(searchText(query).split(/\s+/).filter(Boolean))].slice(0, MAX_SEARCH_WORDS)

/** URL の長さの上限。これより長いものは、URL として読まない */
const MAX_URL = 2000

/**
 * URL として読むには長すぎるか。
 * URL を読む処理（`new URL`・`URL.canParse`）は、ホスト名に重ねる記号が何万個も続くと、長さの2乗の時間がかかる（16万字で数秒）。読ませる前に、これで断る
 */
export const isTooLongUrl = (url: string) => url.length > MAX_URL
