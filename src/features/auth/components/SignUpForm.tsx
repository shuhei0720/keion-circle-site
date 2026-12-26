'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { googleSignInAction, signUpAction } from '../auth.actions'

/** 新規登録のフォーム */
export function SignUpForm() {
  const [state, form] = useFormAction(signUpAction, EMPTY_FORM_STATE)
  if (state.saved) {
    return (
      <div className="note" role="status">
        <p>
          <strong>確認メールを送りました。</strong>
        </p>
        <p>メールのリンクからパスワードを決めてください。リンクの期限は24時間です。</p>
        <p className="meta">届かない場合は迷惑メールを確認してください。</p>
        <p>
          <Link href="/auth/signin">ログイン画面へ</Link>
        </p>
      </div>
    )
  }
  return (
    <>
      <form {...form}>
        <FormError message={state.error} />
        <table className="form-table">
          <tbody>
            <tr>
              <th scope="row">
                <label htmlFor="signup-name">名前</label>
              </th>
              <td>
                <input id="signup-name" name="name" type="text" required maxLength={40} autoComplete="name" />
                <span className="hint">サイトに表示する名前。あとで変更できます。</span>
              </td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="signup-email">メールアドレス</label>
              </th>
              <td>
                <input id="signup-email" name="email" type="email" required autoComplete="email" inputMode="email" />
                <span className="hint">確認メールを送ります。パスワードはそのあとで決めます。</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p className="meta">
          登録すると<Link href="/terms">利用規約</Link>と<Link href="/privacy">プライバシーポリシー</Link>に同意したことになります。
        </p>
        <div className="button-row">
          <SubmitButton className="btn btn-primary" pendingLabel="送信中…">
            確認メールを送る
          </SubmitButton>
        </div>
      </form>

      <h2 className="section-title">Google アカウントで登録</h2>
      <form action={googleSignInAction}>
        <input type="hidden" name="callbackUrl" value="/" />
        <SubmitButton pendingLabel="Google へ移動中…">Google で登録</SubmitButton>
        <p className="meta">パスワードは不要です。</p>
      </form>
    </>
  )
}
