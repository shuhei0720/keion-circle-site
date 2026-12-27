/** 先頭から max 文字まで。絵文字の途中では切らない（片割れが残ると、文字が化けたり、URL を作れずに止まったりする） */
export function cutText(text: string, max: number): string {
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
}

/** 1行の項目（題名・場所など）の値にする。改行などの見えない文字は空白にする（メールの件名や LINE の文面が崩れる） */
export function oneLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim() : ''
}

/** 文字の幅の違い（全角と半角）をそろえる */
export const evenWidth = (text: string) => text.normalize('NFKC')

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
