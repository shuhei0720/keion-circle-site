'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { completeSignUpAction, forgotPasswordAction, resetPasswordAction } from '../auth.actions'
import { PASSWORD_MIN } from '../auth.logic'

/** パスワード再設定のメールを送るフォーム */
export function ForgotPasswordForm() {
  const [state, formAction] = useActionState(forgotPasswordAction, EMPTY_FORM_STATE)
  if (state.saved) {
    return (
      <div className="note" role="status">
        <p>
          <strong>登録されているメールアドレスであれば、再設定のメールを送りました。</strong>
        </p>
        <p>届いたメールのリンクを開いて、新しいパスワードを設定してください（リンクは1時間有効です）。</p>
        <p className="meta">数分待っても届かないときは、迷惑メールのフォルダと、メールアドレスの打ち間違いを確認してください。</p>
        <p>
          <Link href="/auth/signin">ログイン画面へ</Link>
        </p>
      </div>
    )
  }
  return (
    <form action={formAction}>
      <FormError message={state.error} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="forgot-email">メールアドレス</label>
            </th>
            <td>
              <input id="forgot-email" name="email" type="email" required autoComplete="email" inputMode="email" />
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="送信中…">
          再設定のメールを送る
        </SubmitButton>
        <Link href="/auth/signin">ログイン画面へ戻る</Link>
      </div>
    </form>
  )
}

/**
 * パスワードを決めるフォーム。メールのリンクから開く。
 * signup は登録の完了（決めたらログインした状態になる）、reset は再設定。
 */
export function SetPasswordForm({ token, purpose }: { token: string; purpose: 'signup' | 'reset' }) {
  const [state, formAction] = useActionState(purpose === 'signup' ? completeSignUpAction : resetPasswordAction, EMPTY_FORM_STATE)
  const label = purpose === 'signup' ? 'パスワード' : '新しいパスワード'
  return (
    <form action={formAction}>
      <FormError message={state.error} />
      <input type="hidden" name="token" value={token} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="set-password">{label}</label>
            </th>
            <td>
              <input id="set-password" name="password" type="password" required minLength={PASSWORD_MIN} autoComplete="new-password" />
              <span className="hint">{PASSWORD_MIN}文字以上</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="set-password-confirm">{label}（確認）</label>
            </th>
            <td>
              <input id="set-password-confirm" name="passwordConfirm" type="password" required minLength={PASSWORD_MIN} autoComplete="new-password" />
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
          {purpose === 'signup' ? '登録を完了する' : 'パスワードを変更する'}
        </SubmitButton>
      </div>
    </form>
  )
}
