'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { googleSignInAction, resendVerificationAction, signInAction, type SignInState } from '../auth.actions'

const INITIAL: SignInState = { error: null }

/** ログインのフォーム（メールアドレスとパスワード、または Google） */
export function SignInForm({ callbackUrl }: { callbackUrl: string }) {
  const [state, form] = useFormAction(signInAction, INITIAL)
  const [resend, resendAction] = useActionState(resendVerificationAction, EMPTY_FORM_STATE)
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
                <input id="signin-email" name="email" type="email" required autoComplete="email" inputMode="email" />
              </td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="signin-password">パスワード</label>
              </th>
              <td>
                <input id="signin-password" name="password" type="password" required autoComplete="current-password" />
                <span className="hint">
                  <Link href="/auth/forgot-password">パスワードを忘れたとき</Link>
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
        <form action={resendAction} className="note" style={{ marginTop: 12 }}>
          <input type="hidden" name="email" value={state.pendingEmail} />
          {resend.saved ? (
            <span role="status">確認メールを送りました。届いたメールのリンクを開いて、パスワードを決めてください。</span>
          ) : (
            <>
              メールが見つからないときは、送り直せます。 <SubmitButton className="btn btn-small" pendingLabel="送信中…">確認メールを送り直す</SubmitButton>
            </>
          )}
          <FormError message={resend.error} />
        </form>
      )}

      <h2 className="section-title">Google アカウントでログイン</h2>
      <form action={googleSignInAction}>
        <input type="hidden" name="callbackUrl" value={callbackUrl} />
        <SubmitButton pendingLabel="Google へ移動中…">Google でログイン</SubmitButton>
        <p className="meta">はじめての方も、Google アカウントでそのまま登録できます。</p>
      </form>
    </>
  )
}
