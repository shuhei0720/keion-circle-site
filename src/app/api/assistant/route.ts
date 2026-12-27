import { randomUUID } from 'node:crypto'
import { NextResponse, after, type NextRequest } from 'next/server'
import { isAiConfigured } from '@/lib/ai'
import { apiUser } from '@/lib/api'
import { AppError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { siteBaseUrl } from '@/lib/notifications'
import { runAssistant } from '@/features/assistant/assistant.service'
import type { AssistantEvent } from '@/features/assistant/assistant.types'
import { DEVICE_COOKIE, DEVICE_COOKIE_AGE } from '@/features/assistant/usage.logic'
import { originOf } from '@/features/assistant/usage.service'

export const runtime = 'nodejs'
/** AI が何度か調べものをすると、1分を超えることがある（秒） */
export const maxDuration = 120
const ABORT_AFTER_MS = 110_000

/**
 * AI アシスタント。返事を待たせずに少しずつ見せるため、Server Action ではなくここで受ける。
 * 応答は、1行に1つの JSON（AssistantEvent）を順に流す。
 */
export async function POST(request: NextRequest): Promise<Response> {
  const { user, response } = await apiUser()
  if (!user) return response
  if (!isAiConfigured()) return NextResponse.json({ error: 'AI の機能は使えません' }, { status: 503 })
  // 別のサイトに置かれたフォームからは、この形式では送れない（ログイン中の人の権限で、勝手に頼まれるのを防ぐ）
  if (!request.headers.get('content-type')?.startsWith('application/json')) return NextResponse.json({ error: '送り方が正しくありません' }, { status: 415 })
  const body: unknown = await request.json().catch(() => null)
  const { history, request: ask, files } = (typeof body === 'object' && body !== null ? body : {}) as { history?: unknown; request?: unknown; files?: unknown }

  const known = originOf(request.headers, request.cookies.get(DEVICE_COOKIE)?.value)
  const origin = { ...known, device: known.device ?? randomUUID() }

  const deferred: Promise<void>[] = []
  let finish = () => {}
  const finished = new Promise<void>((resolve) => {
    finish = resolve
  })
  // 応答を返し終えたあとも、始めた処理（お知らせメールなど）が終わるまで動かし続ける
  after(async () => {
    await finished
    await Promise.all(deferred)
  })
  const stopped = new AbortController()

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: AssistantEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        } catch {
          // 画面が閉じられたあと。signal で止まるので、ここでは何もしない
        }
      }
      try {
        await runAssistant(user, { history, request: ask, files }, new Date(), {
          origin,
          emit,
          // すぐに始める（会話が終わるのを待つと、その間に止まったときにメールが届かない）。失敗しても、行った操作は成功のままにする
          defer: (name, task) => deferred.push(task().catch((err) => log.error(name, err, { userId: user.id }))),
          signal: AbortSignal.any([request.signal, stopped.signal, AbortSignal.timeout(ABORT_AFTER_MS)]),
        })
        emit({ type: 'end' })
      } catch (err) {
        if (!(err instanceof AppError) && !request.signal.aborted && !stopped.signal.aborted) log.error('api.assistant', err, { userId: user.id })
        emit({ type: 'error', message: err instanceof AppError ? err.message : 'エラーが起きました。時間をおいてやり直してください。' })
      } finally {
        finish()
        try {
          controller.close()
        } catch {
          // すでに閉じている
        }
      }
    },
    /** 画面で「中止」が押されたか、画面が閉じられた */
    cancel() {
      stopped.abort()
    },
  })
  const reply = new NextResponse(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform' } })
  // 使用量を端末ごとに数えるための印。使うたびに期限を延ばす
  reply.cookies.set(DEVICE_COOKIE, origin.device, { httpOnly: true, secure: siteBaseUrl().startsWith('https:'), sameSite: 'lax', path: '/', maxAge: DEVICE_COOKIE_AGE })
  return reply
}
