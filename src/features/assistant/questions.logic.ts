// AI から利用者への質問（ask_user）の純粋関数。入力の確かめ方と、答えの文の作り方。画面とサーバーの両方で使う。
import { ValidationError } from '@/lib/errors'
import { formatWallClock, parseWallClock } from '@/lib/wallclock'

/** 利用者への質問1つ。選択肢のボタンを押すか、書いて答える */
export type Question = {
  text: string
  /** 選択肢。無ければ、書いてもらう */
  options: string[]
  /** いくつでも選べるか */
  multiple: boolean
  /** 無くても進められるか。「なし」を選べるようにする */
  optional: boolean
  /** 選択肢のほかに、日付や日時を選べるようにするか */
  picker: 'date' | 'datetime' | null
}

/** 質問への答え（どちらも質問の順）。選択肢には、ほかの人が付けた題名が並ぶので、利用者が書いたものと混ぜない */
export type Answers = {
  /** 選んだもの */
  answers: string[][]
  /** 質問ごとの欄に書いたもの。書いていなければ空文字 */
  typed?: string[]
}

/** 任意の質問に、答えの1つとして出す */
export const NONE = 'なし'

const MAX_QUESTIONS = 5
const MAX_OPTIONS = 20
const MAX_QUESTION_CHARS = 200
/** 題名（100文字まで）に、日付などを添えられる長さ */
const MAX_OPTION_CHARS = 150
/** 質問ごとの欄に書ける長さ。下の入力欄（MAX_TEXT）と同じ */
export const MAX_TYPED_CHARS = 2000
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

/** 画面から届いた、質問ごとの欄に書いたもの。質問の順に並ぶ。前の版の画面からは届かない */
export function parseTyped(raw: unknown): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_QUESTIONS || !raw.every((value) => typeof value === 'string')) throw new ValidationError('答えを読み取れませんでした。もう一度書いてください')
  const typed = (raw as string[]).map((value) => value.trim())
  if (typed.some((value) => value.length > MAX_TYPED_CHARS)) throw new ValidationError(`答えは、1つ${MAX_TYPED_CHARS}文字以内で書いてください`)
  return typed
}

/** 選択肢（「なし」のほか）か、日付の欄がある質問か */
export const hasChoices = ({ options, picker }: Question): boolean => options.length > 0 || picker !== null

/** 質問ごとの書く欄を出すか。選択肢の無い質問が1つだけなら、下の入力欄がその答えの欄になる */
export const hasOwnFields = (questions: Question[]): boolean => questions.length > 1 || questions.some(hasChoices)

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

/** 送る前の、質問の外側で伝えているもの。written は下の入力欄に何か書いたか、attached は写真や動画を選んだか */
type Beside = { written: boolean; attached: boolean }

const isGiven = ({ answers, typed = [] }: Answers, index: number): boolean => (answers[index]?.length ?? 0) > 0 || Boolean(typed[index])

/** 送ってよいか。必須の質問にすべて答えたか、下の入力欄に何か書いたとき。選んだ写真や動画は、それを頼む質問（選択肢の無いもの）の答えに数える */
export function canAnswer(questions: Question[], given: Answers, { written, attached }: Beside): boolean {
  return written || questions.every((question, index) => question.optional || isGiven(given, index) || (attached && question.options.length === 0 && asksForFiles([question])))
}

/** やり取りに並べる、答えの文。質問が1つなら、答えだけ。何も答えずに送ったら、どれも「未回答」と並べる（空のままだと、何を送ったのかが残らない。「なし」だと、無いと答えたように読める） */
export function answerText(questions: Question[], { answers, typed = [], text }: Answers & { text: string }, attached = false): string {
  const lines = questions.flatMap((question, index) => {
    const given = [...(answers[index] ?? []), ...(typed[index] ? [typed[index]] : [])].join('、')
    if (!given) return []
    return [questions.length === 1 ? given : `${question.text.replace(/[？?。]+([（(].*[）)])?$/, '')}: ${given}`]
  })
  if (lines.length === 0 && !text && !attached) return answerText(questions, { answers: questions.map(() => ['未回答']), text }, true)
  return [...lines, ...(text ? [text] : [])].join('\n')
}

/** カレンダーで選んだ値（`2027-01-09` か `2027-01-09T13:00`）を、答えの文字にする。途中の値なら空 */
export function pickedLabel(value: string): string {
  const date = parseWallClock(value)
  return date ? formatWallClock(date, value.includes('T') ? 'full' : 'date') : ''
}

/** 質問の答え。日付の欄に入れた日は、「足す」を押していなくても答えに入れる */
export function answersOf({ questions, given = [], picked = [], typed = [] }: { questions: Question[]; given?: string[][]; picked?: string[]; typed?: string[] }): Required<Answers> {
  return {
    answers: questions.map((question, index) => {
      const chosen = given[index] ?? []
      const label = pickedLabel(picked[index] ?? '')
      return label && !chosen.includes(label) ? choose(question, chosen, label) : chosen
    }),
    typed: questions.map((_, index) => typed[index]?.trim() ?? ''),
  }
}
