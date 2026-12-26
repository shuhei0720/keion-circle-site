'use client'

import Link from 'next/link'

/** 画面の表示中に予期しないエラーが起きたときの表示（詳しい内容はサーバーの記録に残る） */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <h1 className="page-title">表示できませんでした</h1>
      <p className="note-error" role="alert">
        エラーが起きました。時間をおいて読み込み直してください。
      </p>
      <div className="button-row">
        <button type="button" className="btn" onClick={reset}>
          読み込み直す
        </button>
        <Link href="/">ホームへ</Link>
      </div>
      {error.digest && <p className="meta">エラー番号: {error.digest}</p>}
    </>
  )
}
