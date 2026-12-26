'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { resendVerificationAction, signInAction, type SignInState } from '../auth.actions'
import { PasswordInput } from './PasswordInput'

const INITIAL: SignInState = { error: null }

/** ログインのフォーム（メールアドレスとパスワード） */
export function SignInForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, form] = useFormAction(signInAction, INITIAL)
  const [resend, resendForm] = useFormAction(resendVerificationAction, EMPTY_FORM_STATE)
  return (
    <>
      <form {...form}>
        <FormError message={state.error} />
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <table className="form-table">
          <tbody>
            <tr>
              <th scope="row">
                <label htmlFor="signin-email">メールアドレス</label>
              </th>
              <td>
                <input id="signin-email" name="email" type="email" required autoComplete="username" inputMode="email" />
              </td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="signin-password">パスワード</label>
              </th>
              <td>
                <PasswordInput id="signin-password" autoComplete="current-password" />
                <span className="hint">
                  <Link href="/auth/forgot-password">パスワードを忘れた場合</Link>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <div className="button-row">
          <SubmitButton className="btn btn-primary" pendingLabel="ログイン中…">
            ログイン
          </SubmitButton>
        </div>
      </form>

      {state.pendingEmail && (
        <form {...resendForm} className="note" style={{ marginTop: 12 }}>
          <input type="hidden" name="email" value={state.pendingEmail} />
          {resend.saved ? (
            <span role="status">確認メールを送りました。メールのリンクからパスワードを決めてください。</span>
          ) : (
            <>
              メールが見つからない場合 <SubmitButton className="btn btn-small" pendingLabel="送信中…">確認メールを送り直す</SubmitButton>
            </>
          )}
          <FormError message={resend.error} />
        </form>
      )}

    </>
  )
}
