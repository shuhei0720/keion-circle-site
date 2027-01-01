import { ValidationError } from '@/lib/errors'
import { NONE, answerText, answersAtOnce, answersOf, asksForFiles, canAnswer, choose, hasOwnFields, parseAnswers, parseQuestions, parseTyped, pickedLabel, type Question } from '../questions.logic'

const question = (over: Partial<Question> = {}): Question => ({ text: 'どれにしますか？', options: ['参加', '未定'], multiple: false, optional: false, picker: null, ...over })

describe('parseQuestions', () => {
  it('前後の空白・空・重なりを除く。「なし」は画面が出すので、選択肢から外す', () => {
    expect(parseQuestions([{ question: ' 場所は？ ', options: ['スタジオ梅田', ' スタジオ梅田 ', '', 'なし'], optional: true }])).toEqual([question({ text: '場所は？', options: ['スタジオ梅田'], optional: true })])
    // 「なし」を並べてきた質問は、無くても進めてよい質問
    expect(parseQuestions([{ question: '期限は？', options: ['1/31', 'なし'] }])).toEqual([question({ text: '期限は？', options: ['1/31'], optional: true })])
  })

  it('いくつも選べるのは、選択肢が2つ以上あるときだけ。知らない picker は使わない', () => {
    expect(parseQuestions([{ question: '日は？', options: ['1/9(土)', '1/10(日)'], multiple: true, picker: 'date' }])).toEqual([question({ text: '日は？', options: ['1/9(土)', '1/10(日)'], multiple: true, picker: 'date' })])
    expect(parseQuestions([{ question: '日は？', options: ['1/9(土)'], multiple: true, picker: 'color' }])).toEqual([question({ text: '日は？', options: ['1/9(土)'] })])
    // カレンダーから足せるなら、選択肢が無くてもいくつも選べる
    expect(parseQuestions([{ question: '日は？', options: [], multiple: true, picker: 'date' }])[0].multiple).toBe(true)
  })

  it('数の選択肢は、文字にする', () => {
    expect(parseQuestions([{ question: '金額は？', options: [1000, 2000] }])[0].options).toEqual(['1000', '2000'])
  })

  it('上限ちょうどなら受け付ける', () => {
    const options = Array.from({ length: 20 }, (_, index) => `${index}`.padEnd(150, 'あ'))
    const raw = Array.from({ length: 5 }, (_, index) => ({ question: `${index}`.padEnd(200, 'あ'), options }))
    expect(parseQuestions(raw).map(({ options }) => options.length)).toEqual([20, 20, 20, 20, 20])
  })

  it.each([
    ['質問が無い', []],
    ['質問が多すぎる', Array.from({ length: 6 }, (_, index) => ({ question: `${index}`, options: [] }))],
    ['質問の文が無い', [{ question: ' ', options: ['a'] }]],
    ['質問の文が長い', [{ question: 'あ'.repeat(201), options: [] }]],
    ['選択肢が多すぎる', [{ question: 'a', options: Array.from({ length: 21 }, (_, index) => `${index}`) }]],
    ['選択肢が長い', [{ question: 'a', options: ['あ'.repeat(151)] }]],
    ['同じ質問が2つ', [{ question: 'a', options: [] }, { question: 'a', options: [] }]],
    ['配列でない', 'a'],
    ['中身が文字', ['a']],
    ['選択肢が配列でない', [{ question: 'a', options: 'スタジオ梅田' }]],
    ['選択肢の中身が文字でない', [{ question: 'a', options: [{ label: 'スタジオ梅田' }] }]],
  ])('%sときは断る', (_, raw) => {
    expect(() => parseQuestions(raw)).toThrow(ValidationError)
  })
})

describe('parseAnswers', () => {
  it('質問の順の答えを、そのまま返す', () => {
    expect(parseAnswers([['参加'], [], ['1月9日(土)', '2027年2月6日(土)']])).toEqual([['参加'], [], ['1月9日(土)', '2027年2月6日(土)']])
  })

  it('上限ちょうどなら受け付ける', () => {
    const raw = Array.from({ length: 5 }, () => Array.from({ length: 40 }, () => 'あ'.repeat(150)))
    expect(parseAnswers(raw)).toEqual(raw)
  })

  it.each([['配列でない', null], ['答えが文字', ['参加']], ['答えが数', [[1]]], ['答えが長い', [['あ'.repeat(151)]]], ['答えが多すぎる', [Array.from({ length: 41 }, () => 'a')]], ['質問より多い', Array.from({ length: 6 }, () => [])]])('%sときは断る', (_, raw) => {
    expect(() => parseAnswers(raw)).toThrow(ValidationError)
  })
})

describe('parseTyped', () => {
  it('前後の空白を除いて、質問の順に返す。前の版の画面からは届かない', () => {
    expect(parseTyped([' 18:30 ', '', '1行目\n2行目'])).toEqual(['18:30', '', '1行目\n2行目'])
    expect(parseTyped(undefined)).toEqual([])
  })

  it('上限ちょうどなら受け付ける', () => {
    const raw = Array.from({ length: 5 }, () => 'あ'.repeat(2000))
    expect(parseTyped(raw)).toEqual(raw)
  })

  it.each([['配列でない', 'a'], ['中身が文字でない', [1]], ['空の値', null], ['長い', ['あ'.repeat(2001)]], ['質問より多い', Array.from({ length: 6 }, () => '')]])('%sときは断る', (_, raw) => {
    expect(() => parseTyped(raw)).toThrow(ValidationError)
  })
})

describe('choose', () => {
  it('1つだけ選ぶ質問では、選び直しになる。もう一度押すと外れる', () => {
    expect(choose(question(), ['参加'], '未定')).toEqual(['未定'])
    expect(choose(question(), ['参加'], '参加')).toEqual([])
  })

  it('いくつも選べる質問では、足していく。「なし」とは一緒に選べない', () => {
    const many = question({ multiple: true, optional: true })
    expect(choose(many, ['参加'], '未定')).toEqual(['参加', '未定'])
    expect(choose(many, ['参加', '未定'], NONE)).toEqual([NONE])
    expect(choose(many, [NONE], '参加')).toEqual(['参加'])
  })
})

describe('答え方', () => {
  it('押しただけで答えになるのは、質問が1つで、1つだけ選ぶとき', () => {
    expect(answersAtOnce([question()])).toBe(true)
    expect(answersAtOnce([question({ multiple: true })])).toBe(false)
    expect(answersAtOnce([question(), question({ text: '場所は？' })])).toBe(false)
  })

  const none = { written: false, attached: false }

  it('必須の質問が残っていたら送れない。任意のものは、答えなくても送れる。下の欄に書いてあれば送れる', () => {
    const questions = [question(), question({ text: '場所は？', optional: true })]
    expect(canAnswer(questions, { answers: [] }, none)).toBe(false)
    expect(canAnswer(questions, { answers: [[], ['スタジオ梅田']] }, none)).toBe(false)
    expect(canAnswer(questions, { answers: [['参加'], []] }, none)).toBe(true)
    expect(canAnswer(questions, { answers: [] }, { ...none, written: true })).toBe(true)
  })

  it('質問の欄に書いたものも、その質問への答えに数える。空白だけでは数えない', () => {
    const questions = [question(), question({ text: '何時から？' })]
    const typed = (...values: string[]) => answersOf({ questions, given: [['参加'], []], typed: values })
    expect(canAnswer(questions, typed('', '18:30'), none)).toBe(true)
    expect(canAnswer(questions, typed('', '　 '), none)).toBe(false)
    expect(canAnswer(questions, typed('遅れて参加', ''), none)).toBe(false)
  })

  it('全部が任意なら、何も答えずに送れる。必須が1つでもあれば送れない', () => {
    const optional = [question({ optional: true }), question({ text: '場所は？', optional: true })]
    expect(canAnswer(optional, { answers: [] }, none)).toBe(true)
    expect(canAnswer([...optional, question({ text: '何時から？' })], { answers: [] }, none)).toBe(false)
  })

  it('写真を選んでも、写真を聞かれた質問の答えにしか数えない', () => {
    const photo = question({ text: '写真を選んでください', options: [] })
    const which = question({ text: 'どの報告ですか？' })
    const attached = { ...none, attached: true }
    expect(canAnswer([photo], { answers: [] }, attached)).toBe(true)
    expect(canAnswer([which, photo], { answers: [] }, attached)).toBe(false)
    expect(canAnswer([which, photo], { answers: [['参加']] }, attached)).toBe(true)
    // 「写真」の文字があっても、選択肢から選んでもらう質問の答えにはならない
    expect(canAnswer([question({ text: 'どの活動報告に写真を足しますか？' }), photo], { answers: [] }, attached)).toBe(false)
  })

  it('質問ごとの書く欄は、選択肢の無い質問が1つだけのときは出さない（下の欄が答えの欄になる）', () => {
    const plain = question({ options: [] })
    expect(hasOwnFields([plain])).toBe(false)
    expect(hasOwnFields([question()])).toBe(true)
    expect(hasOwnFields([question({ options: [], picker: 'date' })])).toBe(true)
    expect(hasOwnFields([plain, question({ text: '場所は？', options: [] })])).toBe(true)
  })

  it('写真と動画の欄は、それを聞かれたときだけ出す', () => {
    expect(asksForFiles([question({ text: '場所は？' }), question({ text: '写真・動画を、下の「写真を選ぶ」「動画を選ぶ」から選んでください' })])).toBe(true)
    expect(asksForFiles([question({ text: '場所は？', options: ['写真スタジオ'] })])).toBe(false)
  })

  it('やり取りには、何への答えかが分かるように並べる。質問が1つなら、答えだけ', () => {
    expect(answerText([question()], { answers: [['参加']], text: '' })).toBe('参加')
    expect(answerText([question()], { answers: [[]], typed: ['20時から'], text: '' })).toBe('20時から')
    expect(answerText([question()], { answers: [[]], text: '遅れて行く' })).toBe('遅れて行く')
    const questions = [question({ text: '候補の日は？' }), question({ text: '何時から？（複数可）' }), question({ text: '場所は？' })]
    expect(answerText(questions, { answers: [['1月9日(土)', '1月10日(日)'], [], []], typed: ['2月の土日も', '18:30', ''], text: '題名は冬の練習' })).toBe('候補の日は: 1月9日(土)、1月10日(日)、2月の土日も\n何時から: 18:30\n題名は冬の練習')
  })

  it('何も答えずに送ったら、どれも「なし」と並べる。写真を選んでいれば、並べない', () => {
    const questions = [question({ text: '様子は？', optional: true }), question({ text: '場所は？', optional: true })]
    const empty = { answers: [[], []], typed: ['', ''], text: '' }
    expect(answerText(questions, empty)).toBe('様子は: 未回答\n場所は: 未回答')
    expect(answerText(questions, empty, true)).toBe('')
    expect(answerText(questions, { ...empty, text: 'あとで書く' })).toBe('あとで書く')
    expect(answerText(questions, { ...empty, typed: ['', '駅前'] })).toBe('場所は: 駅前')
  })

  it('カレンダーで選んだ日を、答えの文字にする。途中の値は空', () => {
    expect(pickedLabel('2027-01-09')).toBe('2027年1月9日(土)')
    expect(pickedLabel('2027-01-09T13:00')).toBe('2027年1月9日(土) 13:00')
    expect(pickedLabel('')).toBe('')
    expect(pickedLabel('2027-02-30')).toBe('')
  })
})

describe('answersOf', () => {
  const days = question({ options: ['1月9日(土)'], multiple: true, picker: 'date' })

  it('日付の欄に入れた日は、「足す」を押していなくても答えに入れる', () => {
    expect(answersOf({ questions: [days], given: [['1月9日(土)']], picked: ['2027-01-20'] }).answers).toEqual([['1月9日(土)', '2027年1月20日(水)']])
    expect(answersOf({ questions: [days], picked: ['2027-01-20'] }).answers).toEqual([['2027年1月20日(水)']])
  })

  it('もう足してある日と、入れかけの値は足さない', () => {
    expect(answersOf({ questions: [days], given: [['2027年1月20日(水)']], picked: ['2027-01-20'] }).answers).toEqual([['2027年1月20日(水)']])
    expect(answersOf({ questions: [days, question()], given: [['1月9日(土)']], picked: ['2027-01'] }).answers).toEqual([['1月9日(土)'], []])
  })

  it('1つだけ選ぶ質問では、日付の欄の日が答えになる', () => {
    expect(answersOf({ questions: [question({ picker: 'datetime' })], given: [[]], picked: ['2027-02-06T13:00'] }).answers).toEqual([['2027年2月6日(土) 13:00']])
  })
  it('書いたものは、選んだものと混ぜずに、質問の順に並べる。前後の空白は除く', () => {
    expect(answersOf({ questions: [question(), days], given: [['参加']], typed: ['', ' 2月の土日 '] })).toEqual({ answers: [['参加'], []], typed: ['', '2月の土日'] })
  })
})
