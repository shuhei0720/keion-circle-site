/** 先頭から max 文字まで。絵文字の途中では切らない（片割れが残ると、文字が化けたり、URL を作れずに止まったりする） */
export function cutText(text: string, max: number): string {
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
}

/** 1行の項目（題名・場所など）の値にする。改行などの見えない文字は空白にする（メールの件名や LINE の文面が崩れる） */
export function oneLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim() : ''
}
