import Link from 'next/link'

export default function NotFound() {
  return (
    <>
      <h1 className="page-title">ページが見つかりません</h1>
      <p>削除されたか、URL が間違っています。</p>
      <ul className="dot-list" style={{ marginTop: 12 }}>
        <li>
          <Link href="/">ホームへ</Link>
        </li>
        <li>
          <Link href="/posts">活動報告の一覧へ</Link>
        </li>
        <li>
          <Link href="/activity-schedules">練習の一覧へ</Link>
        </li>
        <li>
          <Link href="/events">ライブの一覧へ</Link>
        </li>
      </ul>
    </>
  )
}
