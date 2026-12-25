'use client'

import Link from 'next/link'

/** 画面の表示中に予期しないエラーが起きたときの表示（詳しい内容はサーバーの記録に残る） */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <h1 className="page-title">表示できませんでした</h1>
      <p className="note-error" role="alert">
        ページの表示中にエラーが起きました。時間をおいて、もう一度お試しください。
      </p>
      <div className="button-row">
        <button type="button" className="btn" onClick={reset}>
          もう一度読み込む
        </button>
        <Link href="/">ホームへ</Link>
      </div>
      {error.digest && <p className="meta">管理者への連絡用の番号: {error.digest}</p>}
    </>
  )
}
