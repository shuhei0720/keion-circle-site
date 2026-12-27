type Props = {
  /** LINE などのアプリの名前 */
  inApp: string
  /** いつものブラウザで開き直す先（LINE だけが対応している） */
  href: string
  /** できないこと。「（アプリ）の中では」に続ける */
  children: string
}

/** アプリの中の画面でできないことの案内と、いつものブラウザでの開き方 */
export function OpenInBrowser({ inApp, href, children }: Props) {
  return (
    <div className="note">
      <p>
        {inApp} の中では{children}Safari や Chrome で開いてください。
      </p>
      {inApp === 'LINE' ? (
        <p>
          <a className="btn" href={href}>
            ブラウザで開く
          </a>
        </p>
      ) : (
        <p className="meta">右上か右下のメニューの「ブラウザで開く」から開けます。</p>
      )}
    </div>
  )
}
