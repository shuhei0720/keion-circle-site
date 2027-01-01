// ローカル開発・E2E 用の、Claude の API の代役。決まった言い方にだけ、決まった動きを返す。外部には接続しない。
// 使い方: node scripts/dev-ai.js  （アプリの側は ANTHROPIC_API_KEY=dev-dummy-key、ANTHROPIC_BASE_URL=http://localhost:3902）
//
// 「題名」は、頼みごとの文の 「」 の中から取る。無ければ、前の頼みごとの題名を使う。
//   日程調整を作って「題名」        → create_poll
//   日程調整を作って                → ask_user（候補の日・時刻・場所）→ create_poll
//   出欠を参加にして「題名」        → list_schedules → answer_attendance
//   出欠を答えたい                  → ask_user（参加・未定・不参加）→ list_schedules → answer_attendance（まだ答えていない予定）
//   下書き「題名」                  → list_schedules → create_report
//     （予定を題名で探す頼みに 2037-03-07 のような日付を書くと、その日だけを調べる。一覧は近い順に30件までなので、書かないと、ほかのテストの予定に押し出される）
//   活動報告を作って                → list_schedules → ask_user（当日の様子・写真と動画）→ create_report（公開）。題名があれば、その予定
//   公開して「題名」                → list_schedules → create_report（一緒に選んだ写真と動画を付けて公開）
//   アイコンにして                  → set_my_avatar（一緒に選んだ写真）
//   やることある？                  → get_overview
//   ゆっくり話して                  → 少しずつ長く返事をする（「止める」を試す）
//   長く話して                      → スマホの画面に収まらない長さの返事を、少しずつする
//   ずっと話して                    → 30秒待ってから、サイトが打ち切るまで、少しずつ返事を続ける
//   考えてから話して                → 15秒待ってから、あいさつを返す
//   壊れて                          → エラーを返す
//   それ以外                        → あいさつを返す
//
// 本物と同じく、道具の呼び出しに結果が返っていない要求は 400 で断る。
import http from 'node:http'
import crypto from 'node:crypto'

const PORT = Number(process.env.DEV_AI_PORT || 3902)
const id = (prefix) => `${prefix}_dev${crypto.randomBytes(9).toString('hex')}`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

/** 道具の呼び出しのすぐあとに、すべての結果が並んでいるか */
function pairingError(messages) {
  for (let i = 0; i < messages.length; i++) {
    const uses = messages[i].role === 'assistant' ? messages[i].content.filter((b) => b.type === 'tool_use') : []
    if (uses.length === 0) continue
    const next = messages[i + 1]?.content ?? []
    const results = new Set((Array.isArray(next) ? next : []).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id))
    const missing = uses.filter((u) => !results.has(u.id))
    if (missing.length > 0) return `messages.${i}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after`
  }
  return null
}

/** `2027-05-01T13:00` の形の、days 日後の日時 */
function daysLater(days, time) {
  return `${new Date(Date.now() + 9 * 3600_000 + days * 86400_000).toISOString().slice(0, 10)}T${time}`
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
/** `1月9日(土)` の形 */
const dayLabel = (iso) => {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  return `${month}月${day}日(${WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]})`
}

/** ask_user の答え（質問の順に、選んだものと、その質問の欄に書かれた文）と、下の欄に書かれた文 */
function answersIn(results) {
  const parsed = results.map((result) => JSON.parse(result.content)).find((content) => content.answers)
  return parsed && { answers: parsed.answers.map(({ chosen, written }) => (written ? [...chosen, written] : chosen)), written: parsed.written ?? '' }
}

/** 会話から、次の返事を決める。戻り値は { text } か { tool: [名前, 入力] } */
function decide(messages) {
  // 最後の頼みごとと、そのあとに返ってきた道具の結果
  let ask = ''
  let title = ''
  let files = []
  let results = []
  for (const message of messages) {
    if (message.role !== 'user') continue
    const texts = message.content.filter((b) => b.type === 'text').map((b) => b.text)
    const chosen = texts.find((text) => text.startsWith('<files>'))?.match(/(写真|動画)\d+(〜(写真|動画)\d+)?/g)
    // 質問に答えるときは、<files> だけが付く
    if (texts.some((text) => !text.startsWith('<files>'))) {
      ask = texts.filter((text) => !/^<(context|files)>/.test(text)).at(-1) ?? ''
      title = ask.match(/「(.+?)」/)?.[1] ?? title
      files = chosen ?? []
      results = []
    } else {
      files = chosen ?? files
      results.push(...message.content.filter((b) => b.type === 'tool_result'))
    }
  }
  const last = results.at(-1)
  if (last?.is_error) return { text: `できませんでした。${last.content}` }
  if (last && last.content.includes('キャンセル')) return { text: '行っていません。' }

  const day = ask.match(/\d{4}-\d{2}-\d{2}/)?.[0]
  const onDay = day ? { from: day, to: day } : {}
  const findSchedule = () => {
    const { schedules = [] } = JSON.parse(results[0].content)
    return schedules.find((s) => s.title === title)
  }

  const told = answersIn(results)
  if (ask.includes('日程調整を作って') && !ask.includes('「')) {
    const days = [29, 30, 31, 32].map((later) => daysLater(later, ''))
    if (!told) {
      const places = ['スタジオ梅田', 'スタジオ難波']
      return {
        tool: [
          'ask_user',
          {
            questions: [
              { question: '候補の日は？', options: days.map(dayLabel), multiple: true, picker: 'date' },
              { question: '何時から？', options: ['10:00', '13:00', '19:00'] },
              { question: '場所は？', options: places, optional: true },
            ],
          },
        ],
      }
    }
    if (results.length > 1) return { text: '作りました。' }
    const [chosenDays, [time], [location]] = told.answers
    // カレンダーで選んだ日は、年も付いて届く
    const dates = chosenDays.map((label) => {
      const [, year, month, date] = label.match(/^(?:(\d+)年)?(\d+)月(\d+)日/)
      return year ? `${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}T` : days.find((iso) => dayLabel(iso) === label)
    })
    return { tool: ['create_poll', { title: told.written.match(/「(.+?)」/)?.[1] ?? '練習の日程調整', kind: 'activity', options: dates.map((date) => `${date}${time}`), ...(!location || location === 'なし' ? {} : { location }) }] }
  }
  if (ask.includes('日程調整を作って')) {
    if (last) return { text: '作りました。' }
    return { tool: ['create_poll', { title, kind: 'activity', options: [daysLater(30, '13:00'), daysLater(31, '13:00')], location: 'スタジオ（AI）' }] }
  }
  if (ask.includes('活動報告を作って')) {
    if (results.length === 0) return { tool: ['list_schedules', { period: 'past', ...onDay }] }
    const { schedules = [] } = JSON.parse(results[0].content)
    const schedule = schedules.find((s) => (ask.includes('「') ? s.title === title : s.report === 'まだ書かれていない'))
    if (!schedule) return { text: '見つかりませんでした。' }
    if (!told) {
      const questions = [
        { question: `「${schedule.title}」の当日の様子は？`, options: [], optional: true },
        { question: '写真・動画を、下の「写真を選ぶ」「動画を選ぶ」から選んでください', options: [], optional: true },
      ]
      return { tool: ['ask_user', { questions }] }
    }
    if (results.length > 2) return { text: '終わりました。' }
    const [[story]] = told.answers
    const text = [story === 'なし' ? '' : story, told.written].filter(Boolean).join('\n')
    const media = { photos: files.filter((name) => name.startsWith('写真')), videos: files.filter((name) => name.startsWith('動画')) }
    return { tool: ['create_report', { schedule_kind: schedule.kind, schedule_id: schedule.id, ...(text ? { story: text } : {}), ...media, publish: true }] }
  }
  // ホームの「AIに頼む」から来た頼み
  if (ask.includes('出欠を答えたい')) {
    if (!told) return { tool: ['ask_user', { questions: [{ question: '参加・未定・不参加の、どれにしますか？', options: ['参加', '未定', '不参加'] }] }] }
    if (results.length === 1) return { tool: ['list_schedules', {}] }
    if (results.length > 2) return { text: '終わりました。' }
    const schedule = JSON.parse(results[1].content).schedules?.find((s) => s.my_attendance === '未回答')
    if (!schedule) return { text: '見つかりませんでした。' }
    return { tool: ['answer_attendance', { kind: schedule.kind, id: schedule.id, status: { 参加: 'yes', 未定: 'maybe', 不参加: 'no' }[told.answers[0][0]] ?? 'yes' }] }
  }
  if (ask.includes('アイコンにして')) return last ? { text: '変えました。' } : { tool: ['set_my_avatar', { photo: files[0] ?? '写真1' }] }
  const reporting = ask.includes('下書き') || ask.includes('公開して')
  if (ask.includes('出欠を参加にして') || reporting) {
    if (results.length === 0) return { tool: ['list_schedules', { ...(reporting ? { period: 'past' } : {}), ...onDay }] }
    if (results.length > 1) return { text: '終わりました。' }
    const schedule = findSchedule()
    if (!schedule) return { text: '見つかりませんでした。' }
    const media = { photos: files.filter((name) => name.startsWith('写真')), videos: files.filter((name) => name.startsWith('動画')) }
    return reporting
      ? { tool: ['create_report', { schedule_kind: schedule.kind, schedule_id: schedule.id, ...media, publish: ask.includes('公開して') }] }
      : { tool: ['answer_attendance', { kind: schedule.kind, id: schedule.id, status: 'yes' }] }
  }
  if (ask.includes('やることある')) {
    if (!last) return { tool: ['get_overview', {}] }
    const { attendance_to_answer: items = [] } = JSON.parse(last.content)
    return { text: [`まだ答えていない出欠が${items.length}件あります。`, ...items.map((s) => `・[${s.title}](${s.path})`)].join('\n') }
  }
  // サイトが打ち切る（110秒）まで続く。iPhone のシミュレータでは、答えている間に欄へ書くのに1分かかることがある。
  // 話し始めるまで待つのは、画面が止まっているうちに、欄を押す位置を測れるようにするため（scripts/iphone/site.js）
  if (ask.includes('ずっと話して')) return { text: 'ずっと話します。'.repeat(1800), startMs: 30_000, delayMs: 100 }
  if (ask.includes('長く話して')) return { text: '長く話します。'.repeat(400), delayMs: 100 }
  if (ask.includes('ゆっくり')) return { text: 'ゆっくり話します。'.repeat(80), delayMs: 100 }
  return { text: 'こんにちは。予定・日程調整・活動報告のことを、お手伝いします。\n[練習の一覧](/activity-schedules) から見ることもできます。', startMs: ask.includes('考えてから') ? 15_000 : 0 }
}

const server = http.createServer(async (req, res) => {
  const fail = (status, type, message) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'request-id': id('req') })
    res.end(JSON.stringify({ type: 'error', error: { type, message } }))
  }
  try {
    if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) return fail(404, 'not_found_error', 'not found')
    const body = await readJson(req)
    const mismatch = pairingError(body.messages)
    if (mismatch) return fail(400, 'invalid_request_error', mismatch)
    if (body.messages.at(-1).role !== 'user') return fail(400, 'invalid_request_error', 'the conversation must end with a user message')
    if (JSON.stringify(body.messages.at(-1)).includes('壊れて')) return fail(400, 'invalid_request_error', 'broken on purpose')

    const { text, tool, delayMs = 0, startMs = 0 } = decide(body.messages)
    if (startMs) await wait(startMs)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'request-id': id('req') })
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    const usage = { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 }
    send('message_start', { message: { id: id('msg'), type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } })
    if (tool) {
      send('content_block_start', { index: 0, content_block: { type: 'tool_use', id: id('toolu'), name: tool[0], input: {} } })
      send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(tool[1]) } })
    } else {
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      for (const part of text.match(/[\s\S]{1,12}/g)) {
        if (res.destroyed) return
        send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: part } })
        if (delayMs) await wait(delayMs)
      }
    }
    send('content_block_stop', { index: 0 })
    send('message_delta', { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 20 } })
    send('message_stop', {})
    res.end()
  } catch (err) {
    console.error('[dev-ai]', err)
    if (!res.headersSent) fail(500, 'api_error', 'internal error')
    else res.end()
  }
})

// 自分のコンピューターの中からだけ使えるようにする
server.listen(PORT, 'localhost', () => console.log(`AI の代役: http://localhost:${PORT}`))
