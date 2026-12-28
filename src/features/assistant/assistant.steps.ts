// AI が選んだ道具を使うところ（準備 → 確認 → 実行）。
import { createHash } from 'node:crypto'
import type { BetaToolResultBlockParam, BetaToolUseBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { AppError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { claimOnce, claimedKeys, clearRateLimit, rateLimitKey } from '@/lib/rate-limit'
import { cutText } from '@/lib/text'
import type { AssistantEvent, AssistantRequest, Confirmation } from './assistant.types'
import { toolsFor } from './tools'
import { ANSWERED_LATER, ASK_TOOL, answerResult } from './tools/ask.tools'
import type { AssistantTool, Prepared, ToolContext, ToolInput } from './tools/tool'

/** AI に返す結果の長さの上限（文字数） */
const MAX_RESULT_CHARS = 24_000
/** AI が一度に使える道具の数。超えた分は行わず、次に回してもらう */
const MAX_TOOLS_AT_ONCE = 20

const FAILED = '途中で失敗した。行われたかどうか分からないので、もう一度行う前に、いまの状態を調べて確かめること'
const STARTED = 'この操作は、前に実行を始めた記録があるので、もう一度は行わなかった。うまくいったかどうかは分からないので、いまの状態を調べて確かめること'
const DECLINED = '利用者が「キャンセル」を選んだので、行っていない'
const OUTDATED = '先に行った操作で内容が変わったので、行わなかった。いまの状態を調べて、必要ならもう一度行うこと'

type Step = { use: BetaToolUseBlockParam; tool?: AssistantTool; prepared: Prepared | null; error: string }
type StepIo = { emit: (event: AssistantEvent) => void; signal: AbortSignal }

function toolResult(use: BetaToolUseBlockParam, content: string, isError = false): BetaToolResultBlockParam {
  // 絵文字の途中で切ると壊れた文字が残り、次の要求が断られるので、半分だけ残った文字は落とす
  const text = content.length > MAX_RESULT_CHARS ? `${cutText(content, MAX_RESULT_CHARS)}\n（長いので、ここまで）` : content
  return { type: 'tool_result', tool_use_id: use.id, content: text, ...(isError ? { is_error: true } : {}) }
}

/** 実行を始めた印の名前。道具の呼び出し1つにつき1回だけ実行する */
const runKey = (ctx: ToolContext, use: BetaToolUseBlockParam) => rateLimitKey('assistant-run', ctx.actor.id, use.id)

function failure(name: string, err: unknown, use: BetaToolUseBlockParam): string {
  if (err instanceof AppError) return err.message
  log.error(name, err, { tool: use.name })
  return FAILED
}

/** 道具の入力を確かめて、実行の準備をする（まだ何も書き換えない） */
async function prepareStep(ctx: ToolContext, use: BetaToolUseBlockParam): Promise<Step> {
  const tool = toolsFor(ctx.actor.role).find((t) => t.name === use.name)
  if (!tool) return { use, prepared: null, error: 'この操作は使えません' }
  try {
    return { use, tool, prepared: await tool.prepare(ctx, use.input as ToolInput), error: '' }
  } catch (err) {
    return { use, tool, prepared: null, error: failure('assistant.prepare', err, use) }
  }
}

/**
 * 先に行った書き換えのあとで、準備をやり直す。
 * 準備は「いまの内容に、変えるところを重ねたもの」を作るので、前のまま実行すると、先の変更を元に戻してしまう。
 */
async function prepareAgain(ctx: ToolContext, step: Step): Promise<Step> {
  const next = await prepareStep(ctx, step.use)
  const shown = (s: Step) => JSON.stringify(s.prepared?.confirm ? [s.prepared.confirm.rows, s.prepared.confirm.warnings] : null)
  // 利用者に見せた内容と変わるなら、行わない
  if (next.prepared && shown(next) !== shown(step)) return { ...next, prepared: null, error: OUTDATED }
  return next
}

async function runStep(ctx: ToolContext, { use, tool, prepared, error }: Step, declined: boolean, emit: StepIo['emit']): Promise<BetaToolResultBlockParam> {
  if (!tool || !prepared) return toolResult(use, error, true)
  const key = runKey(ctx, use)
  try {
    // 通信が途切れて同じ要求が2回届いても、書き換えは1回だけにする（「キャンセル」にも印を付けて、あとから実行されないようにする）
    if (tool.writes && !(await claimOnce(key, ctx.now))) return toolResult(use, STARTED, true)
    if (tool.writes && declined) return toolResult(use, DECLINED)
    const { result, done } = await prepared.run()
    if (done) emit({ type: 'done', ...done })
    return toolResult(use, JSON.stringify(result))
  } catch (err) {
    // 決まりに合わずに断られたときは、何も行われていない。印を消して、送り直されても同じ理由を返せるようにする
    if (err instanceof AppError && tool.writes) await clearRateLimit([key])
    return toolResult(use, failure('assistant.run', err, use), true)
  }
}

/** 確認の枠の内容を表す値。押されたときの内容が、見せた内容と同じかを確かめるために使う */
function digestOf(steps: Step[], items: Confirmation[], also: string[]): string {
  return createHash('sha256').update(JSON.stringify([steps.map((s) => s.use.id), items, also])).digest('hex')
}

/**
 * AI が選んだ道具を使う。確認の要るものが1つでもあれば、確認を求めて止まる（null を返す。どれもまだ実行しない）。
 * @param request 画面から送られてきた続き（確認への返事など）。AI がいま選んだばかりのときは null
 */
export async function runTools(ctx: ToolContext, uses: BetaToolUseBlockParam[], request: AssistantRequest | null, io: StepIo): Promise<BetaToolResultBlockParam[] | null> {
  // 続きのときは、前の要求ですでに実行を始めたものが混ざっていることがある（結果が画面に届く前に、通信が切れた場合）
  const started = request ? await claimedKeys(uses.map((use) => runKey(ctx, use))) : new Set<string>()
  const steps: Step[] = []
  for (const [index, use] of uses.entries()) {
    if (index >= MAX_TOOLS_AT_ONCE) {
      steps.push({ use, prepared: null, error: `一度に使える道具は${MAX_TOOLS_AT_ONCE}個まで。これは行っていないので、必要なら次に使うこと` })
    } else if (started.has(runKey(ctx, use))) {
      steps.push({ use, prepared: null, error: STARTED })
    } else {
      const step = await prepareStep(ctx, use)
      if (step.tool) io.emit({ type: 'status', text: step.tool.status })
      steps.push(step)
    }
  }

  // 一緒に選ばれた書き込みと2つ目の質問は、答えを見てから選び直してもらう。質問の書き方が悪くて出せないときも、書き込みは行わない
  const asking = steps.find((step) => step.use.name === ASK_TOOL)
  for (const step of steps) {
    if (asking && step !== asking && (step.tool?.writes || step.use.name === ASK_TOOL)) Object.assign(step, { prepared: null, error: ANSWERED_LATER })
  }
  const questions = asking?.prepared?.ask
  if (asking && questions) {
    // 答えが届くまで止まる
    if (request?.type !== 'answer') {
      io.emit({ type: 'question', questions })
      return null
    }
    asking.prepared = { run: async () => ({ result: answerResult(questions, request.answers, request.text) }) }
  }

  const items = steps.flatMap((step) => (step.prepared?.confirm ? [step.prepared.confirm] : []))
  // 確認の要らない書き込みも一緒に選ばれていたら、枠に並べて見せる（「キャンセル」なら、書き込みはすべてやめる）
  const also = steps.flatMap(({ tool, prepared }) => (tool?.writes && prepared && !prepared.confirm ? [prepared.also ?? tool.status] : []))
  const decision = request?.type === 'decision' ? request : null
  const declined = decision?.approved === false
  if (items.length > 0 && !declined) {
    const digest = digestOf(steps, items, also)
    // 「実行する」を押すまでの間に、ほかの人が変えて内容が変わっていたら、見せ直す
    if (decision?.digest !== digest) {
      io.emit({ type: 'confirm', items, also, digest, changed: decision !== null })
      return null
    }
  }

  io.signal.throwIfAborted()
  const results: BetaToolResultBlockParam[] = []
  let written = false
  for (const step of steps) {
    const current = written && !declined && step.prepared && step.tool?.writes ? await prepareAgain(ctx, step) : step
    results.push(await runStep(ctx, current, declined, io.emit))
    if (step.tool?.writes) written = true
  }
  return results
}
