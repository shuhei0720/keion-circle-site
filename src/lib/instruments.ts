// 楽器の絵文字。担当やメンバーの楽器を出すときは、名前の代わりに使う（値としては保存しない）。
//
// 絵文字だけで何の楽器か決まるものは、絵文字だけ。ほかの楽器と同じ絵文字になるものは、短い名前を後ろに残す。
// 古い端末で四角にならないように、2017年より前からある絵文字だけを使う。
import { evenWidth, oneLine } from './text'

const MARKS = new Map([
  ['ボーカル', '🎤'],
  ['コーラス', '🎤コーラス'],
  // 以前のデータに残っている値。エレキギターと同じにすると、AI で直したときに、変わった所が無いと扱われる
  ['ギター', '🎸ギター'],
  ['エレキギター', '🎸'],
  ['リードギター', '🎸リード'],
  ['バッキングギター', '🎸バッキング'],
  ['アコースティックギター', '🎸アコギ'],
  ['ベース', '🎸ベース'],
  ['ウクレレ', '🎸ウクレレ'],
  ['ドラム', '🥁'],
  ['カホン', '🥁カホン'],
  ['パーカッション', '🥁パーカッション'],
  ['キーボード', '🎹'],
  ['ピアノ', '🎹ピアノ'],
  ['シンセサイザー', '🎹シンセ'],
  ['バイオリン', '🎻'],
  ['サックス', '🎷'],
  ['トランペット', '🎺'],
  ['フルート', '🎵フルート'],
  ['DJ', '🎧'],
  ['その他', '🎵'],
])

/**
 * 絵文字で始まる名前。はじめから絵で出る文字（🪗・国旗）か、絵で出す印（U+FE0F）の付いた文字（❤️）。
 * Extended_Pictographic は使わない（♪ や ★ が入るかどうかが Unicode の版で違い、サーバーと古いブラウザで答えが食い違う）
 */
const STARTS_WITH_EMOJI = /^(?:\p{Emoji_Presentation}|.\uFE0F)/u

/**
 * 楽器の名前の代わりに、文字だけの所（貼る文・下書き・AI）へ出す印。画面では、専用の絵もある InstrumentMark を使う。表に無い名前（「その他」に書いた名前や、以前のデータに残っている値）は、名前も出す。
 * 絵文字で始まる名前（「🪗アコーディオン」）には、印を足さない（足すと、印が2つ並ぶ）
 */
export function instrumentMark(name: string): string {
  return MARKS.get(name) ?? (STARTS_WITH_EMOJI.test(name) ? name : `🎵${name}`)
}

/** 表にある楽器か。無いものは、「その他」に書いた名前（20文字まであり、印にしても短くならない） */
export const hasInstrumentMark = (name: string): boolean => MARKS.has(name)

const EMOJI = new Set([...MARKS.values()].map((mark) => [...mark][0]))

/** 楽器として読む文字の長さ。楽器の名前（20文字まで）に印が付いても、半角カナで書いても、これより短い */
const INSTRUMENT_TEXT_MAX = 100

/**
 * 書いた楽器を、1行にして、文字の幅（半角カナ・全角の英字）をそろえる。同じ楽器を、同じ値にするため。長すぎるものは null（呼ぶ側が断る）。
 * 長さは、そろえる前に見る（断る文字に、そろえる時間を使わない）
 */
export function instrumentText(raw: unknown): string | null {
  const line = oneLine(raw)
  return line.length > INSTRUMENT_TEXT_MAX ? null : evenWidth(line)
}

/**
 * 印の付いた楽器（「🎸ベース」「🎵タンバリン」）を、楽器の名前に戻す。印でなければ、そのまま返す。
 * AI は印を読むので、楽器を書くときに、読んだ印をそのまま書いてくることがある
 */
export function instrumentOfMark(text: string): string {
  // 長い文字は、印として読まずに返す（呼ぶ側が、名前の長さで断る）。絵文字を外すたびに文字を作り直すので、長さを決めておかないと、絵文字を何万個も並べた入力で長く止まる
  if (text.length > INSTRUMENT_TEXT_MAX) return text
  let now = text.trim()
  // 先頭の絵文字を1つずつ外しながら、表の印と比べる。何回通しても同じ名前になるように、印が重なったもの（「🎵 🎸ベース」）も最後まで読む
  for (let round = 0; ; round++) {
    const chars = [...now]
    const rest = EMOJI.has(chars[0]) ? chars.slice(1).join('').trim() : null
    // 絵文字だけが並んだもの（「🎸🎸」）は、名前が残らないので、そのまま返す
    if (rest === '' && round > 0) return text
    // 絵文字と名前の間を空けて書いたもの（「🎸 ベース」）も、表の印として読む
    const mark = rest === null ? now : `${chars[0]}${rest}`
    for (const [name, listed] of MARKS) if (listed === mark) return name
    if (rest === null) return now
    if (rest === '') return text
    now = rest
  }
}

/** 印の、絵文字の部分だけ */
export function instrumentEmoji(name: string): string {
  return [...instrumentMark(name)][0]
}

/** 楽器を選ぶ欄に出す、絵文字と名前。何の絵文字かが分かるように、選ぶ所では名前も出す */
export const instrumentChoice = (name: string): string => `${instrumentEmoji(name)}\u00a0${name}`
