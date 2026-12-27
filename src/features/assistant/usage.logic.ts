// AI の使用量の数え方。使った費用（100万分の1ドル）で数え、5時間ごと・1週間ごとの上限と比べる。
import { formatWallClock, dayKey, instantToWallClock } from '@/lib/wallclock'
import type { Usage, UsageBar } from './assistant.types'

const HOUR_MS = 60 * 60 * 1000
const MINUTE_MS = 60 * 1000
const DOLLAR = 1_000_000

/** 1トークンあたりの費用（100万分の1ドル）。モデル（assistant.model.ts）を替えたら、一緒に直す */
const PRICE = { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 }
/** 代わりのモデルが答えたときの単価の倍率。どのモデルになるかは決まっていないので、高いほうで見る */
const FALLBACK_TIMES = 1.25

/** 1回の返事の長さの上限（トークン） */
export const MAX_OUTPUT_TOKENS = 16000
/** 途中で止まった返事の長さは分からないので、1秒にこれだけ書いたとみなす（トークン） */
const OUTPUT_PER_SECOND = 100

/** 最初に使ってからこの時間が過ぎると、0に戻る */
export const PERIODS = {
  session: { ms: 5 * HOUR_MS, label: '5時間', limit: 3 * DOLLAR },
  week: { ms: 7 * 24 * HOUR_MS, label: '1週間', limit: 10 * DOLLAR },
} as const

/** 接続元だけ上限を広げる倍率。スタジオの Wi-Fi や携帯の回線では、何人かが同じ接続元になるため */
export const ADDRESS_TIMES = 2
/** サイト全体の1週間の上限。端末も接続元も変えながら使われたときの歯止め */
export const SITE_WEEK_LIMIT = 30 * DOLLAR
/** 始めた頼みを終わらせるために、上限のこの倍までは AI を呼ぶ */
export const FINISHING_TIMES = 1.25

/** 端末の印を入れる Cookie */
export const DEVICE_COOKIE = 'ai_device'
/** ブラウザが覚えておく最長の期間（秒） */
export const DEVICE_COOKIE_AGE = 400 * 24 * 60 * 60

/** Cookie の中身が、このサイトの付けた形か。違うものは、印が無いものとして扱う */
export function parseDevice(value: string | undefined): string | null {
  return value && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value) ? value : null
}

/**
 * 接続元を数えるときのまとまり。IPv6 は、1台の端末が番号を次々に変えるので、回線ごとに決まっている前半（64ビット）だけを使う。
 * 分からないときと、同じ機械の中からのとき（手元で動かしているとき）は null。全員が同じに見えるので数えない。
 */
export function addressBlock(address: string): string | null {
  const v4 = address.match(/^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i)
  if (v4) return v4[1].startsWith('127.') ? null : v4[1]
  if (!address.includes(':') || address === '::1') return null
  const [front, back] = address.toLowerCase().split('::').map((part) => (part ? part.split(':') : []))
  const groups = back ? [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back] : front
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')
}

type Tokens = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }
/** AI の返事に付いてくる数。iterations には、途中で断って別のモデルに代わった分も、1つずつ入る */
export type ReplyTokens = Tokens & { iterations?: ({ type: string } & Tokens)[] | null }

/** AI の返事1つぶんの費用 */
export function costOf({ iterations, ...total }: ReplyTokens): number {
  const parts = iterations && iterations.length > 0 ? iterations : [{ type: 'message', ...total }]
  const cost = parts.reduce((sum, part) => {
    const once = part.input_tokens * PRICE.input + (part.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite + (part.cache_read_input_tokens ?? 0) * PRICE.cacheRead + part.output_tokens * PRICE.output
    return sum + once * (part.type === 'fallback_message' ? FALLBACK_TIMES : 1)
  }, 0)
  return Math.ceil(cost)
}

/** 途中で止まった返事の費用。読ませた分は返事のはじめに分かるので、書いた分だけを、かかった時間から見積もる */
export function costOfCut(tokens: ReplyTokens, elapsedMs: number): number {
  const written = Math.min(MAX_OUTPUT_TOKENS, Math.ceil((elapsedMs / 1000) * OUTPUT_PER_SECOND))
  return costOf(tokens) + Math.max(0, written - tokens.output_tokens) * PRICE.output
}

/** 指示文と道具の説明を読ませる費用（多めの見積もり） */
const INSTRUCTIONS_COST = 0.2 * DOLLAR

/** 会話を読ませる費用の見積もり。1文字を1トークンとみる */
export const inputEstimate = (sentChars: number): number => INSTRUCTIONS_COST + sentChars * PRICE.cacheWrite

/** AI を1回呼ぶ前に、仮で数えておく量。いちばん長い返事が来ても足りるようにする */
export const reserveFor = (sentChars: number): number => inputEstimate(sentChars) + MAX_OUTPUT_TOKENS * PRICE.output

export type Counter = { key: string; period: keyof typeof PERIODS; limit: number; site: boolean }
export type Counted = Counter & { count: number; resetAt: Date }

/** 上限の times 倍に達しているもの。いくつもあるときは、いちばん遅く戻るもの（それまでは頼めないため） */
export function lastToReset(counted: Counted[], times: number): Counted | null {
  const reached = counted.filter(({ count, limit }) => count >= limit * times)
  return reached.sort((a, b) => b.resetAt.getTime() - a.resetAt.getTime())[0] ?? null
}

/** 「17:30」。今日でなければ「1月3日(日) 9:00」。分の途中で戻るときは、次の分にする */
function resetLabel(resetAt: Date, now: Date): string {
  const [reset, today] = [instantToWallClock(new Date(Math.ceil(resetAt.getTime() / MINUTE_MS) * MINUTE_MS)), instantToWallClock(now)]
  return formatWallClock(reset, dayKey(reset) === dayKey(today) ? 'time' : 'short')
}

export function reachedMessage({ period, site, resetAt }: Counted, now: Date): string {
  return `${site ? 'サイト全体の' : ''}${PERIODS[period].label}の上限に達しました。${resetLabel(resetAt, now)} に戻ります。`
}

function toBar(counted: Counted[], period: Counter['period'], now: Date): UsageBar {
  const { label } = PERIODS[period]
  const [most] = counted.filter((c) => c.period === period && !c.site && c.count > 0).sort((a, b) => b.count / b.limit - a.count / a.limit)
  if (!most) return { label, percent: 0, resets: null }
  // 使いはじめは1%、上限に達するまでは99%にとどめる（0% と 100% は、文字どおりのときだけ）
  const percent = most.count >= most.limit ? 100 : Math.min(99, Math.max(1, Math.round((most.count / most.limit) * 100)))
  return { label, percent, resets: { at: most.resetAt.getTime(), label: resetLabel(most.resetAt, now) } }
}

/** 開いたままの画面に出す使用量。期間が切れたものは0に戻す（ほかの単位で使った分は、次に頼むか開き直したときに出る） */
export function barsAt({ bars }: Usage, now: number): UsageBar[] {
  return bars.map((bar) => (bar.resets && bar.resets.at <= now ? { ...bar, percent: 0, resets: null } : bar))
}

/** 画面に出す使用量。ユーザー・端末・接続元のうち、いちばん使っているもの */
export function toUsage(counted: Counted[], now: Date): Usage {
  return { at: now.getTime(), bars: [toBar(counted, 'session', now), toBar(counted, 'week', now)] }
}
