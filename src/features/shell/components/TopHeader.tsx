import Link from 'next/link'
import { SITE_DESC } from '../shell.logic'
import blue from '../images/top/blue.webp'
import green from '../images/top/green.webp'
import orange from '../images/top/orange.webp'
import red from '../images/top/red.webp'
import violet from '../images/top/violet.webp'

/**
 * ライブで演奏している写真を、照明の色が虹の順（赤・橙・緑・青・紫）になるように並べる。
 * 同じ人を2回出さない。自撮りや集合写真は使わない。
 * だれでも見られるページなので、公開中の活動報告に載っている写真だけを使う。
 * 差し替えるときは、顔を横の真ん中・上から4割の高さに置いて、縦長（3:4）に切り出す（スマホでは、真ん中の3割ほどだけが見える）
 */
const PHOTOS = [red, orange, green, blue, violet]

/** ログインしていない人のトップの帯。ライブの写真・題名・ログインの入り口 */
export function TopHeader() {
  return (
    <header className="top-header">
      <div className="top-photos" aria-hidden="true">
        {PHOTOS.map((photo, index) => (
          <span key={photo.src} style={{ '--i': index } as React.CSSProperties}>
            {/* 大きさを合わせた写真を用意してあるので、縮小のサービスは通さない */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.src}
              alt=""
              width={photo.width}
              height={photo.height}
              fetchPriority={index < 3 ? 'high' : undefined}
            />
          </span>
        ))}
      </div>
      <div className="top-body">
        <h1 className="top-title">BOLD 軽音</h1>
        <p className="top-desc">{SITE_DESC}</p>
        <p className="top-links">
          <Link href="/auth/signin" className="top-login">
            ログイン
          </Link>
          <Link href="/auth/signup" className="top-signup">
            新規登録
          </Link>
        </p>
      </div>
    </header>
  )
}
