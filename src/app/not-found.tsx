import Link from 'next/link'

export default function NotFound() {
  return (
    <>
      <h1 className="page-title">ページが見つかりません</h1>
      <p>お探しのページは、削除されたか、アドレスが変わった可能性があります。</p>
      <ul className="dot-list" style={{ marginTop: 12 }}>
        <li>
          <Link href="/">ホームへ</Link>
        </li>
        <li>
          <Link href="/posts">活動報告の一覧へ</Link>
        </li>
        <li>
          <Link href="/schedule">予定の一覧へ</Link>
        </li>
      </ul>
    </>
  )
}
