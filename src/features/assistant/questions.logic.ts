// AI から利用者への質問（ask_user）の純粋関数。入力の確かめ方と、答えの文の作り方。画面とサーバーの両方で使う。
import { ValidationError } from '@/lib/errors'
import { formatWallClock, parseWallClock } from '@/lib/wallclock'

/** 利用者への質問1つ。選択肢のボタンで答える。選択肢に無いことは、入力欄に書いてもらう */
export type Question = {
  text: string
  /** 選択肢。無ければ、入力欄に書いてもらう */
  options: string[]
  /** いくつでも選べるか */
  multiple: boolean
  /** 無くても進められるか。「なし」を選べるようにする */
  optional: boolean
  /** 選択肢のほかに、日付や日時を選べるようにするか */
  picker: 'date' | 'datetime' | null
}

/** 任意の質問に、答えの1つとして出す */
export const NONE = 'なし'

const MAX_QUESTIONS = 5
const MAX_OPTIONS = 20
const MAX_QUESTION_CHARS = 200
/** 題名（100文字まで）に、日付などを添えられる長さ */
const MAX_OPTION_CHARS = 150
/** 1つの質問で選べる数。カレンダーから足した日も入る */
const MAX_CHOSEN = 40

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function parseQuestion(raw: unknown): Question {
  const text = isRecord(raw) && typeof raw.question === 'string' ? raw.question.trim() : ''
  if (!isRecord(raw) || !text || text.length > MAX_QUESTION_CHARS) throw new ValidationError(`question は${MAX_QUESTION_CHARS}文字以内で書いてください`)
  const given: unknown = raw.options ?? []
  if (!Array.isArray(given) || !given.every((option) => typeof option === 'string' || typeof option === 'number')) throw new ValidationError('options は文字の配列で渡してください')
  const all = [...new Set(given.map((option) => String(option).trim()))].filter(Boolean)
  const options = all.filter((option) => option !== NONE)
  if (options.length > MAX_OPTIONS) throw new ValidationError(`options は${MAX_OPTIONS}個までにしてください`)
  if (options.some((option) => option.length > MAX_OPTION_CHARS)) throw new ValidationError(`options は1つ${MAX_OPTION_CHARS}文字以内で書いてください`)
  const picker = raw.picker === 'date' || raw.picker === 'datetime' ? raw.picker : null
  return { text, options, multiple: raw.multiple === true && (options.length > 1 || picker !== null), optional: raw.optional === true || all.includes(NONE), picker }
}

/** AI が渡してきた質問を確かめる */
export function parseQuestions(raw: unknown): Question[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_QUESTIONS) throw new ValidationError(`questions は1〜${MAX_QUESTIONS}個で渡してください`)
  const questions = raw.map(parseQuestion)
  if (new Set(questions.map((question) => question.text)).size < questions.length) throw new ValidationError('同じ question が2つあります')
  return questions
}

/** 画面から届いた答え。質問の順に並ぶ。答えていない質問は空 */
export function parseAnswers(raw: unknown): string[][] {
  if (!Array.isArray(raw) || raw.length > MAX_QUESTIONS) throw new ValidationError('答えを読み取れませんでした。もう一度選んでください')
  return raw.map((chosen) => {
    if (!Array.isArray(chosen) || chosen.length > MAX_CHOSEN || !chosen.every((value) => typeof value === 'string' && value.length <= MAX_OPTION_CHARS)) {
      throw new ValidationError('答えを読み取れませんでした。もう一度選んでください')
    }
    return chosen as string[]
  })
}

/** ほかの選択肢と、「なし」は一緒に選べない。1つだけの質問では、選び直しになる */
export function choose(question: Question, chosen: string[], value: string): string[] {
  if (chosen.includes(value)) return chosen.filter((item) => item !== value)
  if (!question.multiple || value === NONE) return [value]
  return [...chosen.filter((item) => item !== NONE), value]
}

/** 写真や動画を選んでもらう質問があるか。選ぶ欄は、このときだけ出す */
export const asksForFiles = (questions: Question[]): boolean => questions.some(({ text }) => /写真|動画/.test(text))

/** 押しただけで答えになるか。質問が1つで、1つだけ選ぶとき */
export const answersAtOnce = (questions: Question[]): boolean => questions.length === 1 && !questions[0].multiple

/** 送ってよいか。必須の質問にすべて答えたか、入力欄に何か書いたとき。選んだ写真や動画は、それを頼む質問（選択肢の無いもの）の答えに数える */
export function canAnswer(questions: Question[], answers: string[][], { typed, attached }: { typed: boolean; attached: boolean }): boolean {
  const answered = (question: Question, index: number) => (answers[index]?.length ?? 0) > 0 || (attached && question.options.length === 0 && asksForFiles([question]))
  return typed || (questions.some(answered) && questions.every((question, index) => question.optional || answered(question, index)))
}

/** やり取りに並べる、答えの文。質問が1つなら、答えだけ */
export function answerText(questions: Question[], answers: string[][], text: string): string {
  const lines = questions.flatMap((question, index) => {
    const chosen = answers[index] ?? []
    if (chosen.length === 0) return []
    return [questions.length === 1 ? chosen.join('、') : `${question.text.replace(/[？?。]+([（(].*[）)])?$/, '')}: ${chosen.join('、')}`]
  })
  return [...lines, ...(text ? [text] : [])].join('\n')
}

/** カレンダーで選んだ値（`2027-01-09` か `2027-01-09T13:00`）を、答えの文字にする。途中の値なら空 */
export function pickedLabel(value: string): string {
  const date = parseWallClock(value)
  return date ? formatWallClock(date, value.includes('T') ? 'full' : 'date') : ''
}

/** 質問の答え（質問の順）。日付の欄に入れた日は、「足す」を押していなくても答えに入れる */
export function answersOf({ questions, given = [], picked = [] }: { questions: Question[]; given?: string[][]; picked?: string[] }): string[][] {
  return questions.map((question, index) => {
    const chosen = given[index] ?? []
    const label = pickedLabel(picked[index] ?? '')
    return label && !chosen.includes(label) ? choose(question, chosen, label) : chosen
  })
}
