import { handOverAsk, takeAsk } from '../assistant.client'
import { clearChats, createChatStore, getChatStore } from '../assistant.store'
import type { AssistantEvent, AssistantRequest, HistoryMessage } from '../assistant.types'

// 通信だけを代役にする。保存（sessionStorage）と、進行の仕組みは本物を使う
type Sent = { history: HistoryMessage[]; request: AssistantRequest; emit: (event: AssistantEvent) => void; finish: () => void; fail: () => void; signal: AbortSignal }
const mockSent: Sent[] = []
jest.mock('../assistant.client', () => ({
  ...jest.requireActual('../assistant.client'),
  sendRequest: (history: HistoryMessage[], request: AssistantRequest, signal: AbortSignal, emit: (event: AssistantEvent) => void) =>
    new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')))
      mockSent.push({ history, request, emit, signal, finish: resolve, fail: () => reject(new Error('lost')) })
    }),
}))

const userTurn = (text: string): AssistantEvent => ({ type: 'history', message: { role: 'user', content: [{ type: 'text', text }] } })
const reply = (text: string): AssistantEvent => ({ type: 'history', message: { role: 'assistant', content: [{ type: 'text', text }] } })
const toolCall: AssistantEvent = { type: 'history', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'create_poll', input: {} }] } }
const confirm: AssistantEvent = { type: 'confirm', items: [{ title: '日程調整を作る', rows: [], warnings: [] }], also: [], digest: 'd1', changed: false }
const texts = (store: ReturnType<typeof createChatStore>) => store.snapshot().chat.items.map((item) => ('text' in item ? item.text : item.label))

beforeEach(() => {
  mockSent.length = 0
  clearChats()
})

it('返事を順に受け取り、保存する。開き直しても続きから読める', async () => {
  const store = createChatStore('u1')
  const sending = store.send({ type: 'message', text: 'やあ' })
  const [sent] = mockSent
  expect(store.snapshot().status).toBe('送っています')
  sent.emit(userTurn('やあ'))
  sent.emit({ type: 'text', text: 'こん' })
  sent.emit({ type: 'text', text: 'にちは' })
  expect(store.snapshot().streaming).toBe('こんにちは')
  sent.emit(reply('こんにちは'))
  sent.emit({ type: 'end' })
  sent.finish()
  await expect(sending).resolves.toBeNull()
  expect(store.snapshot()).toMatchObject({ status: null, streaming: '' })
  expect(texts(createChatStore('u1'))).toEqual(['やあ', 'こんにちは'])
  expect(createChatStore('u1').snapshot().chat.history).toHaveLength(2)
})

it('答えている間に「新しい会話」を押したら、前の会話の続きは戻ってこない', async () => {
  const store = createChatStore('u1')
  const sending = store.send({ type: 'message', text: 'ひみつの相談' })
  store.reset()
  expect(mockSent[0].signal.aborted).toBe(true)
  mockSent[0].emit(reply('ひみつの答え'))
  await sending
  expect(texts(store)).toEqual([])
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('ひみつ')
})

it('画面を離れて戻っても、同じ進行につながる。答えている間は、二重に送らない', async () => {
  void getChatStore('u1').send({ type: 'message', text: '1つ目' })
  await expect(getChatStore('u1').send({ type: 'message', text: '2つ目' })).resolves.toBe('2つ目')
  expect(mockSent).toHaveLength(1)
  mockSent[0].emit(userTurn('1つ目'))
  mockSent[0].emit({ type: 'text', text: '答え' })
  mockSent[0].emit(reply('答え'))
  expect(texts(getChatStore('u1'))).toEqual(['1つ目', '答え'])
})

it('受け付けられる前に失敗したら、書いた文章を返す', async () => {
  const store = createChatStore('u1')
  const sending = store.send({ type: 'message', text: '大事な頼み' })
  mockSent[0].fail()
  await expect(sending).resolves.toBe('大事な頼み')
  expect(texts(store)).toEqual(['通信が途中で切れました。もう一度「頼む」を押してください。'])
})

it('確認の返事が届いたか分からないときは、枠を戻して、もう一度押せるようにする', async () => {
  const store = createChatStore('u1')
  const first = store.send({ type: 'message', text: '作って' })
  for (const event of [userTurn('作って'), toolCall, confirm]) mockSent[0].emit(event)
  mockSent[0].finish()
  await first
  expect(store.snapshot().chat.confirm).toMatchObject({ digest: 'd1' })

  const second = store.send({ type: 'decision', approved: true, digest: 'd1' })
  expect(store.snapshot().chat.confirm).toBeNull()
  mockSent[1].fail()
  await second
  expect(store.snapshot().chat.confirm).toMatchObject({ digest: 'd1' })
  expect(texts(store).at(-1)).toContain('ボタンを、もう一度押してください')
})

it('区切られたら自動で続きを送る。3回続いたら、利用者に任せる', async () => {
  const store = createChatStore('u1')
  const sending = store.send({ type: 'message', text: '長い頼み' })
  mockSent[0].emit(userTurn('長い頼み'))
  for (let i = 0; i < 4; i++) {
    mockSent[i].emit({ type: 'paused' })
    mockSent[i].finish()
    await new Promise((resolve) => setTimeout(resolve))
  }
  await sending
  expect(mockSent.map((sent) => sent.request.type)).toEqual(['message', 'continue', 'continue', 'continue'])
})

it('別の人がログインしたら、前の人の会話を捨てる', () => {
  void getChatStore('u1').send({ type: 'message', text: 'ひみつの相談' })
  expect(texts(getChatStore('u2'))).toEqual([])
  expect(mockSent[0].signal.aborted).toBe(true)
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('ひみつ')
})

describe('ホームからの受け渡し', () => {
  it('頼んだ本人が、すぐに開いたときだけ、1回だけ渡す', () => {
    handOverAsk('u1', '次の予定、不参加で', 1000)
    expect(takeAsk('u1', 2000)).toBe('次の予定、不参加で')
    expect(takeAsk('u1', 2000)).toBeNull()
  })

  it('別の人と、時間がたったあとには渡さない（その場で捨てる）', () => {
    handOverAsk('u1', '次の予定、不参加で', 1000)
    expect(takeAsk('u2', 2000)).toBeNull()
    expect(takeAsk('u1', 2000)).toBeNull()
    handOverAsk('u1', '次の予定、不参加で', 1000)
    expect(takeAsk('u1', 61_000)).toBeNull()
  })
})
