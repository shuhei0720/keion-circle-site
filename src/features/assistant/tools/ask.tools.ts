// 利用者に聞く道具。画面には、質問ごとに、選択肢のボタンと書く欄が出る。
import { NONE, hasOwnFields, parseQuestions, type Answers, type Question } from '../questions.logic'
import type { AssistantTool } from './tool'

export const ASK_TOOL = 'ask_user'

/** 質問と一緒に選ばれた書き込みと、2つ目の質問への、断りの理由 */
export const ANSWERED_LATER = '質問と同時には行えないので、行っていない。答えを見てから、必要ならもう一度選ぶこと'

/** AI に返す、質問への答え */
export function answerResult(questions: Question[], { answers, typed = [], text }: Answers & { text: string }): unknown {
  // 質問ごとの欄を出していないときは、下の欄がその質問の答え
  const own = hasOwnFields(questions)
  const written = own ? typed : [text]
  return {
    ...(own && text ? { written: text } : {}),
    // つないだ文にすると、「、」の入った題名1つと、2つ選んだときの区別が付かない
    answers: questions.map((question, index) => {
      const chosen = answers[index] ?? []
      // 「なし」を押したあとに書いたときは、書いたほうが答え
      return written[index] ? { question: question.text, chosen: chosen.filter((value) => value !== NONE), written: written[index] } : { question: question.text, chosen }
    }),
  }
}

export const askTools: AssistantTool[] = [
  {
    name: ASK_TOOL,
    description:
      '利用者に質問する。画面には選択肢のボタンが出て、答えが結果として返る。聞きたいことがあるときは、文章で聞かず、必ずこれを使う。まとめて聞けるものは、1回に全部入れる。' +
      '結果の chosen は選んだもの、その隣の written は、その質問の欄に利用者が書いた文（いくつも選べる質問では、両方を合わせて答えとする）。answers の外の written は、ほかに伝えてきたこと。質問への答えが、ここに書いてあることもある。answers と食い違うときは、answers の外の written に合わせる。どこにも答えが無い質問は、答えていない。',
    properties: {
      questions: {
        type: 'array',
        minItems: 1,
        maxItems: 5,
        items: {
          type: 'object',
          properties: {
            question: { type: 'string', description: '聞くこと。短く1文で書く。例: いつにしますか？' },
            options: {
              type: 'array',
              items: { type: 'string' },
              description:
                '選択肢（20個まで）。そのまま答えになる短い言葉にする。例: 1/9(土) 13:00。道具で調べた実際の値（予定や日程調整の題名、前に使った場所、メンバーの名前）か、日付・時刻・金額・数のように計算で出せるものを並べる。場所や曲名を作って並べない。「なし」「その他」「自分で入力」は画面に出るので入れない。並べられるものが無ければ空にする（どの質問にも、書いて答える欄が付く）',
            },
            multiple: { type: 'boolean', description: 'いくつも選べるとき true（日程調整の候補の日、曲、準備など）' },
            optional: { type: 'boolean', description: '無くても進められるとき true。画面に「任意」と「なし」が出る' },
            picker: { type: 'string', enum: ['date', 'datetime'], description: '選択肢に無い日付（date）や日時（datetime）を、カレンダーから選べるようにする' },
          },
          required: ['question', 'options'],
        },
      },
    },
    required: ['questions'],
    status: '質問を用意しています',
    writes: false,
    prepare: async (_ctx, input) => ({ ask: parseQuestions(input.questions), run: async () => ({ result: null }) }),
  },
]
