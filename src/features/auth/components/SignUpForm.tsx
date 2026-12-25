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
        <p>届いたメールのリンクを開いて、パスワードを決めると、登録が終わります（リンクは24時間有効です）。</p>
        <p className="meta">メールが届かないときは、迷惑メールのフォルダも確認してください。</p>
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
                <span className="hint">サイトの中で表示される名前です。あとから変えられます。</span>
              </td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="signup-email">メールアドレス</label>
              </th>
              <td>
                <input id="signup-email" name="email" type="email" required autoComplete="email" inputMode="email" />
                <span className="hint">このアドレスに確認メールを送ります。パスワードは、メールのリンクを開いたあとで決めます。</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p className="meta">
          登録すると、<Link href="/terms">利用規約</Link>と<Link href="/privacy">プライバシーポリシー</Link>に同意したことになります。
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
        <p className="meta">パスワードを決めなくても、Google アカウントだけで登録できます。</p>
      </form>
    </>
  )
}
