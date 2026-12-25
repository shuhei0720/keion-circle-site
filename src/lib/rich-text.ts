// 利用者が入力した文章を、安全に表示できる部品の列に分解する（HTML として解釈しない）。

export type RichSegment = { type: 'text'; value: string } | { type: 'link'; href: string }
export type RichLine = { kind: 'text' | 'heading'; segments: RichSegment[] }

// URL の終わりとみなす文字（空白、かっこ、日本語の句読点など）
const URL_PATTERN = /https?:\/\/[^\s<>"'`「」『』（）()、。，．【】]+/g
const TRAILING = /[.,!?:;]+$/

/** HTML タグを取り除く。<br> は改行にする */
export function stripTags(text: string): string {
  let rest = text.replace(/<br\s*\/?>/gi, '\n')
  // 取り除いた前後がつながって、また新しいタグの形になることがあるので、変わらなくなるまで繰り返す
  for (;;) {
    const next = rest.replace(/<\/?[a-zA-Z][^>]*>/g, '')
    if (next === rest) return rest
    rest = next
  }
}

function splitLinks(line: string): RichSegment[] {
  const segments: RichSegment[] = []
  let last = 0
  for (const match of line.matchAll(URL_PATTERN)) {
    const raw = match[0]
    const href = raw.replace(TRAILING, '')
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
  return stripTags(text.replace(/\r\n/g, '\n'))
    .split('\n')
    .map((line) => {
      const heading = /^#{1,3}\s+(.*)$/.exec(line)
      return heading ? { kind: 'heading' as const, segments: splitLinks(heading[1]) } : { kind: 'text' as const, segments: splitLinks(line) }
    })
}
