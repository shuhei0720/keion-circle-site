'use client'

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type RefObject } from 'react'
import type { FormState } from '@/lib/form-state'
import { useKeepInput } from './KeepInput'
import { lostResponseMessage } from './keepPageOnFailure'

type Action<S> = (prev: S, formData: FormData) => Promise<S>

type FormProps = {
  ref: RefObject<HTMLFormElement | null>
  action: (formData: FormData) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

type Options = {
  /** 保存できて、ほかのページへ移るときに呼ばれる。返事を待たずにほかのページへ移っていても呼ばれる */
  onRedirect?: (path: string) => void
  /** 通信が切れて、返事が届かなかったときの文 */
  lostMessage?: string
}

/** 保存のあとの `redirect()` は、例外の形で届く。その行き先（ほかの失敗なら null） */
function redirectPath(err: unknown): string | null {
  const digest = err instanceof Error && 'digest' in err ? String(err.digest) : ''
  return digest.startsWith('NEXT_REDIRECT;') ? digest.split(';')[2] : null
}

/**
 * フォームを Server Action につなぐ。`useActionState` と同じ使い方で、違いは4つ:
 * - 入力エラーで戻ってきたときに、入力した内容を消さない
 * - 通信が切れて返事が届かなくても、エラー画面に変えずに、フォームの中で知らせる
 * - 結果の知らせ（「保存しました」やエラー）が画面の外にあるときは、見える所まで送る（スマホでは、下のボタンを押すと上の知らせが見えない）
 * - 保存できたら、端末に残した入力の続き（KeepInput）を消す
 *
 * React は `<form action>` の処理が終わるたびに入力欄を元の値へ戻すので、そのまま使うと
 * 「題名を入れ忘れた」だけで、書いた本文がすべて消える。そこで送信を自前で行い、
 * 入力欄を戻すのは保存に成功したときだけにする。
 *
 * action には Server Action をそのまま渡す。関数で包むと、画面を動かすプログラムが届くまで、押しても送れない
 *
 * @example
 *   const [state, form] = useFormAction(saveAction, EMPTY_FORM_STATE)
 *   return <form {...form}> ... </form>
 */
export function useFormAction<S extends FormState>(action: Action<S>, initial: S, { onRedirect, lostMessage }: Options = {}): [state: S, form: FormProps, pending: boolean] {
  const { finish, keeps } = useKeepInput()
  // 送ったのが、続きを残しているフォームか。返事が届いたときには、フォームが画面に無いことがあるので、送るときに確かめる
  const isKept = useRef(false)
  // 画面の準備が終わる前に押されたときの分。ブラウザの標準の送信で動き、結果はここに入る
  // 型の都合（Awaited<S>）で initial を言い換えている。S は Promise ではないので、中身は同じ
  const [first, plainAction] = useActionState<S, FormData>(action, initial as Awaited<S>)
  const [current, send, pending] = useActionState<S, FormData>(async (prev, data) => {
    try {
      const result = await action(prev, data)
      // 返事の前にほかのページへ移っていても、送れた分を続きに残さない
      if (!result.error && isKept.current) finish()
      return result
    } catch (err) {
      const path = redirectPath(err)
      if (path) onRedirect?.(path)
      // ログインが切れてログイン画面へ移るときは、戻ったあとに続きから入れられるように残す
      if (path && !path.startsWith('/auth/') && isKept.current) finish()
      return { ...prev, saved: false, error: lostResponseMessage(err, lostMessage) }
    }
  }, first)
  const state = current as S
  const ref = useRef<HTMLFormElement>(null)
  const untouched = useRef(initial)

  useEffect(() => {
    if (state === untouched.current) return
    // 成功して同じ画面に留まるとき（コメントの投稿、回答の保存など）は、入力欄を最新の値に戻す。
    // 標準の送信で開き直したページ（first）では、欄はもう最新なので、触らない
    if (!state.error && state !== first) ref.current?.reset()
    ref.current?.querySelector('[role="alert"], [role="status"]')?.scrollIntoView({ block: 'nearest' })
  }, [state, first])

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    // 押したボタンの値（「公開する」か「下書き」か、など）は自動では入らないので、足す
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    if ((submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) && submitter.name) {
      data.append(submitter.name, submitter.value)
    }
    isKept.current = keeps(event.currentTarget)
    startTransition(() => send(data))
  }

  return [state, { ref, action: plainAction, onSubmit }, pending]
}
