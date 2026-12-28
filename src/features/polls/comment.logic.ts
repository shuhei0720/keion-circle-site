// 日程の表の中のコメントの、長さと分け方。スマホでは縦書きにする。
import { cutText } from '@/lib/text'

/** はじめから見せる長さ（文字）。これより長いコメントをそのまま出すと、その人の列だけが広がって、表が見づらくなる */
const SHOWN = 60

/** 縦書きの1行の長さの上限（文字）。短いと、10人のうち半分がコメントを書いただけで、表が画面の幅に入らない */
const MAX_LINE = 20

/** 表に出す文。長いものは途中で切る */
export function shownComment(text: string): { shown: string; more: boolean } {
  return text.length > SHOWN ? { shown: `${cutText(text, SHOWN - 10)}…`, more: true } : { shown: text, more: false }
}

/** 縦書きにしたときの、1文字の長さ（文字）。半角の英字と記号は横に倒れて短くなり、絵文字は少し長い。足りないと次の行に回るので、長めに数える */
function charLength(char: string): number {
  if (/\p{Extended_Pictographic}/u.test(char)) return 1.3
  if (/[MW@%]/.test(char)) return 1.1
  if (/[A-Z&]/.test(char)) return 0.85
  return /[ -/:-~]/.test(char) ? 0.6 : 1
}

const verticalLength = (text: string) => [...text].reduce((sum, char) => sum + charLength(char), 0)

/** 縦書きの1行の長さ。どの人の列も同じにする */
export const commentLine = (texts: string[]) => Math.min(Math.ceil(Math.max(...texts.map(verticalLength), 0)), MAX_LINE)

/**
 * 縦書きにしたときの行の数。Safari は、折り返した縦書きの幅を表の列に数えず、隣の列に重ねるので、幅をこちらで決める。
 * 「、」が行の頭に来ないように早めに折り返すことがあるので、1行を1文字短く数える
 */
export function commentLines(text: string, line: number): number {
  const length = verticalLength(text)
  return length <= line ? 1 : Math.ceil(length / (line - 1))
}

/** 「13」「13:00」「13:00-15:00」のように、2けたまでの数字と区切りだけの、ひと続きの半角 */
const SHORT_NUMBERS = /^[^0-9A-Za-z]*\d{1,2}(?:[:~-]\d{1,2})*[^0-9A-Za-z]*$/

/** 縦書きの中で立てて書く数字を分ける。「3,000」や URL の中の数字は、一部だけ向きが変わるので分けない */
export function uprightParts(text: string): { part: string; upright: boolean }[] {
  return text.split(/([!-~]+)/).flatMap((run) => (SHORT_NUMBERS.test(run) ? run.split(/(\d+)/).map((part, index) => ({ part, upright: index % 2 === 1 })) : [{ part: run, upright: false }]))
}
