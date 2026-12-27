import { proxyResultText } from '../proxy-attendance.logic'

const person = (name: string) => ({ id: name, name, avatarUrl: null })

it.each([
  [{ saved: [person('けんた'), person('みなみ')], skipped: [], gone: 0 }, '2人の出欠を保存しました。'],
  [{ saved: [person('けんた')], skipped: [person('みなみ'), person('そら')], gone: 1 }, '1人の出欠を保存しました。みなみ、そら さんは回答が変わっていたので、変えていません。1人は退会していました。'],
  [{ saved: [], skipped: [person('みなみ')], gone: 0 }, 'みなみ さんは回答が変わっていたので、変えていません。'],
])('代わりに入れた出欠の、結果の知らせ', (result, text) => expect(proxyResultText(result)).toBe(text))
