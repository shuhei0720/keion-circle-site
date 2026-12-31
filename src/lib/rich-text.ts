// 利用者が入力した文章を、安全に表示できる部品の列に分解する（HTML として解釈しない）。

type RichSegment = { type: 'text'; value: string } | { type: 'link'; href: string }
type RichLine = { kind: 'text' | 'heading'; segments: RichSegment[] }

// URL の終わりとみなす文字（空白、かっこ、日本語の句読点など）
const URL_PATTERN = /https?:\/\/[^\s<>"'`「」『』（）()、。，．【】]+/g
const TRAILING = '.,!?:;'

/** URL の終わりに付いた句読点を落とす。後ろから数える（正規表現の `+$` で探すと、句読点が何万個も続く文で、長さの2乗の時間がかかる） */
function withoutTrailing(url: string): string {
  let end = url.length
  while (end > 0 && TRAILING.includes(url[end - 1])) end--
  return url.slice(0, end)
}

function splitLinks(line: string): RichSegment[] {
  const segments: RichSegment[] = []
  let last = 0
  for (const match of line.matchAll(URL_PATTERN)) {
    const raw = match[0]
    const href = withoutTrailing(raw)
    const start = match.index
    if (start > last) segments.push({ type: 'text', value: line.slice(last, start) })
    segments.push({ type: 'link', href })
    last = start + href.length
  }
  if (last < line.length) segments.push({ type: 'text', value: line.slice(last) })
  return segments
}

const MAX_LINK_CHARS = 48
const GOOGLE_MAPS = /^https:\/\/(?:www\.google\.(?:com|co\.jp)\/maps(?:[/?]|$)|maps\.google\.(?:com|co\.jp)\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/)/

/**
 * リンクに表示する文字。長い URL は後ろを省く（地図の URL は、画面の何行分にもなるため）。
 * どこへ飛ぶのかが分かるように、サイトの名前は必ず見せる。Google マップだけは「地図を開く」と書く。
 */
export function linkLabel(href: string): string {
  if (GOOGLE_MAPS.test(href)) return '地図を開く'
  const chars = [...href]
  if (chars.length <= MAX_LINK_CHARS) return href
  const site = /^https?:\/\/[^/?#]*/.exec(href)![0]
  return `${chars.slice(0, Math.max(MAX_LINK_CHARS, [...site].length)).join('')}…`
}

/** 文章を行ごとの部品にする。`# ` で始まる行は見出し */
export function parseRichText(text: string | null | undefined): RichLine[] {
  if (!text) return []
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      // 空白の並びを読み切ってから先へ進む（`(?!\s)`）。無いと、行の途中に行の区切りの文字があるとき、空白の1つ1つから読み直して、長さの2乗の時間がかかる
      const heading = /^#{1,3}\s+(?!\s)(.*)$/.exec(line)
      return heading ? { kind: 'heading' as const, segments: splitLinks(heading[1]) } : { kind: 'text' as const, segments: splitLinks(line) }
    })
}
