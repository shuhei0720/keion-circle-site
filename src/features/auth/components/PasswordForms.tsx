'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { completeSignUpAction, forgotPasswordAction, resetPasswordAction } from '../auth.actions'
import { PASSWORD_MIN } from '../auth.logic'
import { PasswordInput } from './PasswordInput'

/** パスワード再設定のメールを送るフォーム */
export function ForgotPasswordForm() {
  const [state, form] = useFormAction(forgotPasswordAction, EMPTY_FORM_STATE)
  if (state.saved) {
    return (
      <div className="note" role="status">
        <p>
          <strong>登録済みのメールアドレスであれば、再設定のメールが届きます。</strong>
        </p>
        <p>メールのリンクから新しいパスワードを設定してください。リンクの期限は1時間です。</p>
        <p className="meta">届かない場合は、迷惑メールとアドレスの間違いを確認してください。</p>
        <p>
          <Link href="/auth/signin">ログイン画面へ</Link>
        </p>
      </div>
    )
  }
  return (
    <form {...form}>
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
 * @param email 登録のメールアドレス。欄として置くと、端末がパスワードと一緒に保存する（無いと、次のログインでパスワードしか入らない）
 */
export function SetPasswordForm({ token, email, purpose }: { token: string; email: string; purpose: 'signup' | 'reset' }) {
  const [state, form] = useFormAction(purpose === 'signup' ? completeSignUpAction : resetPasswordAction, EMPTY_FORM_STATE)
  const label = purpose === 'signup' ? 'パスワード' : '新しいパスワード'
  return (
    <form {...form}>
      <FormError message={state.error} />
      <input type="hidden" name="token" value={token} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="set-password-email">メールアドレス</label>
            </th>
            <td>
              <input id="set-password-email" type="email" value={email} autoComplete="username" readOnly />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="set-password">{label}</label>
            </th>
            <td>
              <PasswordInput id="set-password" minLength={PASSWORD_MIN} autoComplete="new-password" />
              <span className="hint">{PASSWORD_MIN}文字以上</span>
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
