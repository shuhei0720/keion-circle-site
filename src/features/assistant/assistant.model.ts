// Claude の API の呼び出し。1回ぶんの返事を受け取るところまでを受け持つ。
import Anthropic from '@anthropic-ai/sdk'
import type { BetaMessage, BetaMessageParam, BetaTool } from '@anthropic-ai/sdk/resources/beta/messages/messages'
import { AppError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { MAX_OUTPUT_TOKENS, type ReplyTokens } from './usage.logic'

/** 替えたら、使用量の単価（usage.logic.ts の PRICE）も直す */
const MODEL = 'claude-opus-5-6'

let client: Anthropic | null = null

/** 鍵は環境変数 ANTHROPIC_API_KEY にだけ置く。接続先は、テストのときだけ ANTHROPIC_BASE_URL で代役（scripts/dev-ai.js）に替える */
function aiClient(): Anthropic {
  client ??= new Anthropic({ maxRetries: 2 })
  return client
}

type ModelRequest = {
  /** 指示文。役割ごとに決まった文（assistant.prompt.ts の systemPrompt） */
  system: string
  messages: BetaMessageParam[]
  tools: BetaTool[]
  signal: AbortSignal
  onText: (delta: string) => void
  /** 使ったトークンの数。返事のはじめ（読ませた分）と、終わりに届く */
  onTokens: (tokens: ReplyTokens) => void
}

/** 受け口の制限時間に掛かったとき（「中止」のときは、だれにも見えない） */
export const TIMED_OUT = '時間がかかりすぎたため中止しました。やり直してください。'

/** 利用者に見せる文面に直す。原因の詳細は記録にだけ残す */
function toAppError(err: unknown, firstTurn: boolean): unknown {
  if (err instanceof Anthropic.APIUserAbortError) return new AppError(TIMED_OUT)
  if (err instanceof Anthropic.APIError) {
    // 会話の内容が混ざらないように、番号と種類だけを記録する
    log.warn('assistant.model.failed', { status: err.status ?? null, kind: err.name, type: err.type, code: err.errorCode, requestId: err.requestID ?? null })
    if (err instanceof Anthropic.RateLimitError) return new AppError('AI が混み合っています。1分ほど待ってやり直してください。')
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.PaymentRequiredError) {
      return new AppError('AI に接続できませんでした。サイト管理者が API キー（ANTHROPIC_API_KEY）と残高を確認してください。')
    }
    // 最初の頼みごとから断られるのは、会話ではなく設定（モデルの名前など）の問題
    if (err instanceof Anthropic.BadRequestError && firstTurn) return new AppError('AI の設定に問題があります。サイト管理者に連絡してください。')
    if (err instanceof Anthropic.BadRequestError) return new AppError('会話の続きを読み取れませんでした。「新しい会話」からやり直してください。')
    return new AppError('AI に接続できませんでした。時間をおいてやり直してください。')
  }
  if (err instanceof Anthropic.AnthropicError) {
    // 返事を読み取れなかったとき。例外の文面には会話の内容が入ることがあるので、記録しない
    log.warn('assistant.model.failed', { status: null, kind: err.name, requestId: null })
    return new AppError('AI の返事を読み取れませんでした。やり直してください。')
  }
  return err
}

export async function askModel({ system, messages, tools, signal, onText, onTokens }: ModelRequest): Promise<BetaMessage> {
  const startedAt = Date.now()
  try {
    const stream = aiClient().beta.messages.stream(
      {
        model: MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: { effort: 'medium' },
        // 道具の説明と指示文は、役割が同じなら、どの会話でも同じ。ここまでを別に覚えておいてもらい、新しい会話でも使い回す
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        tools,
        messages,
        // ここまでの会話を覚えておいてもらい、次の呼び出しを安く速くする
        cache_control: { type: 'ephemeral' },
        // 安全のための判定で断られたときに、代わりのモデルで答え直してもらう
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal }
    )
    stream.on('text', onText)
    stream.on('streamEvent', (event, { usage }) => {
      if (event.type === 'message_start' || event.type === 'message_delta') onTokens(usage)
    })
    const message = await stream.finalMessage()
    log.info('assistant.model', {
      ms: Date.now() - startedAt,
      model: message.model,
      stop: message.stop_reason,
      input: message.usage.input_tokens,
      cached: message.usage.cache_read_input_tokens,
      written: message.usage.cache_creation_input_tokens,
      output: message.usage.output_tokens,
    })
    return message
  } catch (err) {
    throw toAppError(err, messages.length === 1)
  }
}
