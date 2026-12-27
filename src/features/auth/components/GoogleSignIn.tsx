import { OpenInBrowser } from '@/components/OpenInBrowser'
import { SubmitButton } from '@/components/SubmitButton'
import { googleSignInAction } from '../auth.actions'

type Props = {
  label: string
  hint: string
  className?: string
  callbackUrl: string
  /** LINE などのアプリの中で開いているときの、アプリの名前 */
  inApp: string | null
  /** いつものブラウザで開き直す先 */
  externalHref: string
}

/** Google でのログイン・登録。アプリの中の画面では Google に断られるので、ボタンの代わりに開き方を出す */
export function GoogleSignIn({ label, hint, className, callbackUrl, inApp, externalHref }: Props) {
  if (inApp) {
    return (
      <OpenInBrowser inApp={inApp} href={externalHref}>
        {' Google を使えません。'}
      </OpenInBrowser>
    )
  }
  return (
    <form action={googleSignInAction}>
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <SubmitButton className={className} pendingLabel="Google へ移動中…">
        {label}
      </SubmitButton>
      <p className="meta">{hint}</p>
    </form>
  )
}
