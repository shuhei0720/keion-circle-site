'use client'

import './globals.css'

/**
 * 画面の枠ごと表示できないときの表示。無いと、Next.js の英語の画面になる。
 * ほかの部品が届いていないときにも出るので、部品を使わずに書く
 */
export default function GlobalErrorPage({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="ja">
      <body>
        <title>表示できませんでした</title>
        <div className="site">
          <div className="columns">
            <main className="main">
              <h1 className="page-title">表示できませんでした</h1>
              <p className="note-error" role="alert">
                電波を確かめて、読み込み直してください。
              </p>
              <div className="button-row">
                <button type="button" className="btn" onClick={() => window.location.reload()}>
                  読み込み直す
                </button>
              </div>
              {error.digest && <p className="meta">エラー番号: {error.digest}</p>}
            </main>
          </div>
        </div>
      </body>
    </html>
  )
}
