import { handOverAsk, takeAsk } from '../assistant.client'
import { clearChats, createChatStore, getChatStore } from '../assistant.store'
import type { AssistantEvent, AssistantRequest, ChatFile, HistoryMessage } from '../assistant.types'

// 通信だけを代役にする。保存（sessionStorage）と、進行の仕組みは本物を使う
type Sent = { history: HistoryMessage[]; files: ChatFile[]; request: AssistantRequest; emit: (event: AssistantEvent) => void; finish: () => void; fail: () => void; signal: AbortSignal }
const mockSent: Sent[] = []
jest.mock('../assistant.client', () => ({
  ...jest.requireActual('../assistant.client'),
  sendRequest: ({ history, files }: { history: HistoryMessage[]; files: ChatFile[] }, request: AssistantRequest, signal: AbortSignal, emit: (event: AssistantEvent) => void) =>
    new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')))
      mockSent.push({ history, files, request, emit, signal, finish: resolve, fail: () => reject(new Error('lost')) })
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
  expect(store.snapshot().status).toBe('送信中')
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
  expect(texts(store)).toEqual(['通信が切れました。もう一度「頼む」を押してください。'])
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
  expect(texts(store).at(-1)).toContain('ボタンをもう一度押してください')
})

describe('AI からの質問', () => {
  const questionCall: AssistantEvent = { type: 'history', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_q', name: 'ask_user', input: {} }] } }
  const attend = { text: 'どれにしますか？', options: ['参加', '不参加'], multiple: false, optional: false, picker: null }
  const place = { text: '場所は？', options: ['スタジオ梅田'], multiple: false, optional: true, picker: null }

  /** 頼んで、質問が出た所まで進める */
  async function asked(questions: (typeof attend)[]) {
    const store = createChatStore('u1')
    const first = store.send({ type: 'message', text: '出欠を答えたい' })
    for (const event of [userTurn('出欠を答えたい'), questionCall, { type: 'question', questions }] as AssistantEvent[]) mockSent[0].emit(event)
    mockSent[0].finish()
    await first
    return store
  }

  it('答えを送ると質問は消え、やり取りに質問と答えが並ぶ。開き直しても質問は残っている', async () => {
    await asked([attend])
    const store = createChatStore('u1')
    expect(store.snapshot().chat.question).toEqual({ questions: [attend] })
    void store.send({ type: 'answer', answers: [['参加']], text: '' })
    expect(mockSent[1].request).toEqual({ type: 'answer', answers: [['参加']], text: '', added: 0 })
    expect(store.snapshot().chat.question).toBeNull()
    expect(texts(store)).toEqual(['出欠を答えたい', 'どれにしますか？', '参加'])
  })

  it('質問が2つ以上なら、答えのほうに何への答えかを付ける。選んだ写真も一緒に送る', async () => {
    const store = await asked([attend, place])
    store.pick({ kind: 'photo', url: 'https://img.example/1.jpg', name: 'IMG_1.jpg' })
    void store.send({ type: 'answer', answers: [['参加'], ['スタジオ梅田']], text: '' })
    expect(mockSent[1].request).toMatchObject({ added: 1 })
    expect(mockSent[1].files).toEqual([{ kind: 'photo', url: 'https://img.example/1.jpg' }])
    expect(store.snapshot().chat.items.at(-1)).toEqual({ kind: 'user', text: 'どれにしますか: 参加\n場所は: スタジオ梅田', files: '写真1枚' })
  })

  it('選んだものと書いたものは、送る前に開き直しても残る', async () => {
    const store = await asked([attend, place])
    store.choose({ given: [['参加'], []], picked: ['', '2027-01-20'], typed: ['遅れる', ''] })
    expect(createChatStore('u1').snapshot().chat.question).toEqual({ questions: [attend, place], given: [['参加'], []], picked: ['', '2027-01-20'], typed: ['遅れる', ''] })
  })

  it('質問に答えずに別のことを頼んで、届かなかったときは、質問ではなく頼みに戻す', async () => {
    const store = await asked([attend])
    const sending = store.send({ type: 'message', text: '次の練習は？' })
    mockSent[1].fail()
    await expect(sending).resolves.toBe('次の練習は？')
    expect(store.snapshot().chat.question).toBeNull()
    expect(texts(store).at(-1)).toContain('もう一度「頼む」を押してください')
  })

  it('届かなかったら、質問を、答えた状態で戻す。書いた文も返す', async () => {
    const store = await asked([attend])
    const sending = store.send({ type: 'answer', answers: [[]], typed: ['夜だけ参加'], text: '仕事です' })
    mockSent[1].fail()
    await expect(sending).resolves.toBe('仕事です')
    expect(store.snapshot().chat.question).toEqual({ questions: [attend], given: [[]], typed: ['夜だけ参加'] })
    expect(texts(store)).toEqual(['出欠を答えたい', '通信が切れました。もう一度「答える」を押してください。'])
  })

  it('何も答えずに送ると、やり取りには「なし」と出る。届かなかったら、何も選んでいない状態に戻す', async () => {
    const store = await asked([place, { ...place, text: 'メモは？' }])
    const sending = store.send({ type: 'answer', answers: [[], []], typed: ['', ''], text: '' })
    expect(texts(store).at(-1)).toBe('場所は: 未回答\nメモは: 未回答')
    mockSent[1].fail()
    await sending
    expect(store.snapshot().chat.question).toMatchObject({ given: [[], []], typed: ['', ''] })
  })

  it('送っている途中で読み込み直されたら、質問を、答えた状態で戻す', async () => {
    const store = await asked([attend])
    void store.send({ type: 'answer', answers: [[]], typed: ['夜だけ参加'], text: '仕事です' })
    const reopened = createChatStore('u1')
    expect(reopened.snapshot().chat.question).toEqual({ questions: [attend], given: [[]], typed: ['夜だけ参加'] })
    expect(reopened.takeUnsent()).toBe('仕事です')
    expect(texts(reopened)).toEqual(['出欠を答えたい', '送信の途中でページが読み込み直されました。もう一度「答える」を押してください。'])
  })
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

describe('写真と動画', () => {
  const photo = (n: number) => ({ kind: 'photo' as const, url: `https://img.example/${n}.jpg`, name: `IMG_${n}.jpg` })

  it('選んだものを、次の頼みに添える。ファイルの名前は送らない。開き直しても残る', async () => {
    createChatStore('u1').pick(photo(1))
    const store = createChatStore('u1')
    store.pick(photo(2))
    store.pick({ kind: 'video', url: 'https://video.example/1.mp4', name: 'ライブ.mov' })
    store.unpick(photo(1).url)
    const sending = store.send({ type: 'message', text: '' })
    const files = [{ kind: 'photo', url: photo(2).url }, { kind: 'video', url: 'https://video.example/1.mp4' }]
    expect(mockSent[0].request).toEqual({ type: 'message', text: '', added: 2 })
    expect(mockSent[0].files).toEqual(files)
    expect(store.snapshot().chat).toMatchObject({ tray: [], items: [{ kind: 'user', files: '写真1枚・動画1本' }] })
    mockSent[0].emit(userTurn('<files>'))
    mockSent[0].finish()
    await sending

    // 次の頼みでも、前に渡したものを同じ順で送る
    store.pick(photo(3))
    void store.send({ type: 'message', text: 'これも' })
    expect(mockSent[1].files).toEqual([...files, { kind: 'photo', url: photo(3).url }])
    expect(mockSent[1].request).toMatchObject({ added: 1 })
  })

  it('受け付けられる前に失敗したら、選んだものも戻す', async () => {
    const store = createChatStore('u1')
    store.pick(photo(1))
    const sending = store.send({ type: 'message', text: '報告を書いて' })
    store.pick(photo(2))
    mockSent[0].fail()
    await sending
    expect(store.snapshot().chat).toMatchObject({ files: [], tray: [photo(1), photo(2)] })
  })

  it('「新しい会話」で、送ったものの一覧を返す。答えている途中なら、使われるかもしれないので返さない', async () => {
    const store = createChatStore('u1')
    store.pick(photo(1))
    const sending = store.send({ type: 'message', text: '報告を書いて' })
    mockSent[0].emit(userTurn('報告を書いて'))
    mockSent[0].finish()
    await sending
    store.pick(photo(2))
    expect(store.reset()).toEqual([photo(1).url, photo(2).url])
    expect(store.snapshot().chat).toMatchObject({ files: [], tray: [] })

    store.pick(photo(3))
    void store.send({ type: 'message', text: '報告を書いて' })
    expect(store.reset()).toEqual([])
  })

  it('通信が切れたり中止したりした会話のものは、サーバーが使うかもしれないので、片付けに回さない', async () => {
    for (const cut of ['fail', 'stop'] as const) {
      mockSent.length = 0
      const store = createChatStore('u1')
      store.pick(photo(1))
      const sending = store.send({ type: 'message', text: '下書きにして' })
      mockSent[0].emit(userTurn('下書きにして'))
      if (cut === 'fail') mockSent[0].fail()
      else store.stop()
      await sending
      // そのあとの頼みが最後まで終わっても、前の分がどうなったかは分からないまま
      const next = store.send({ type: 'message', text: 'どうなった？' })
      mockSent[1].emit(userTurn('どうなった？'))
      mockSent[1].finish()
      await next
      store.pick(photo(2))
      expect(store.unpick(photo(2).url)).toEqual([])
      expect(store.reset()).toEqual([])
      // 新しい会話では、また片付けられる
      store.pick(photo(3))
      expect(store.unpick(photo(3).url)).toEqual([photo(3).url])
    }
  })

  it('受け付けられる前に読み込み直しても、文章と選んだものは残る', async () => {
    const store = createChatStore('u1')
    store.pick(photo(1))
    void store.send({ type: 'message', text: '報告を書いて' })
    const reopened = createChatStore('u1')
    expect(reopened.snapshot().chat).toMatchObject({ files: [], tray: [photo(1)], items: [{ kind: 'error' }] })
    expect(reopened.takeUnsent()).toBe('報告を書いて')
    expect(reopened.takeUnsent()).toBeNull()

    // 受け付けられたあとなら、頼んだものとして残す
    void reopened.send({ type: 'message', text: '報告を書いて' })
    mockSent[1].emit(userTurn('報告を書いて'))
    const again = createChatStore('u1')
    expect(again.snapshot().chat).toMatchObject({ files: [{ kind: 'photo', url: photo(1).url }], tray: [] })
    expect(again.takeUnsent()).toBeNull()
  })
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

describe('使用量', () => {
  const usage = (percent: number): AssistantEvent => ({ type: 'usage', usage: { at: percent, bars: [{ label: '5時間', percent, resets: null }] } })

  it('届くたびに、新しい量に替える。会話を始め直しても残る', async () => {
    const store = createChatStore('u1')
    const sending = store.send({ type: 'message', text: 'やあ' })
    for (const event of [userTurn('やあ'), usage(3), usage(5)]) mockSent[0].emit(event)
    mockSent[0].finish()
    await sending
    expect(store.snapshot().usage?.bars[0].percent).toBe(5)
    store.reset()
    expect(store.snapshot().usage?.bars[0].percent).toBe(5)
  })

  it('確認の枠が出ているときに別のことを頼んで断られたら、枠は残る', async () => {
    const store = createChatStore('u1')
    const first = store.send({ type: 'message', text: '作って' })
    for (const event of [userTurn('作って'), toolCall, confirm]) mockSent[0].emit(event)
    mockSent[0].finish()
    await first
    const second = store.send({ type: 'message', text: 'やっぱり別のこと' })
    mockSent[1].emit({ type: 'error', message: '5時間の上限に達しました。17:00 に戻ります。' })
    mockSent[1].finish()
    await expect(second).resolves.toBe('やっぱり別のこと')
    expect(store.snapshot().chat.confirm?.digest).toBe('d1')
    expect(texts(store).at(-1)).toBe('5時間の上限に達しました。17:00 に戻ります。')
  })
})
