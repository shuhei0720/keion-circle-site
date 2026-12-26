import { SubmitButton } from '@/components/SubmitButton'
import { googleSignInAction } from '../auth.actions'

type Props = {
  title: string
  label: string
  hint: string
  callbackUrl: string
  /** LINE などのアプリの中で開いているときの、アプリの名前 */
  inApp: string | null
  /** いつものブラウザで開き直す先（LINE だけが対応している） */
  externalHref: string
}

/** Google でのログイン・登録。アプリの中の画面では Google に断られるので、ボタンの代わりに開き方を出す */
export function GoogleSignIn({ title, label, hint, callbackUrl, inApp, externalHref }: Props) {
  return (
    <>
      <h2 className="section-title">{title}</h2>
      {inApp ? (
        <div className="note">
          <p>{inApp} の中では Google を使えません。Safari や Chrome で開いてください。</p>
          {inApp === 'LINE' ? (
            <p>
              <a className="btn" href={externalHref}>
                ブラウザで開く
              </a>
            </p>
          ) : (
            <p className="meta">右上か右下のメニューの「ブラウザで開く」から開けます。</p>
          )}
        </div>
      ) : (
        <form action={googleSignInAction}>
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <SubmitButton pendingLabel="Google へ移動中…">{label}</SubmitButton>
          <p className="meta">{hint}</p>
        </form>
      )}
    </>
  )
}
