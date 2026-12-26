import Link from 'next/link'
import { SITE_DESC } from '../shell.logic'
import blue from '../images/top/blue.webp'
import green from '../images/top/green.webp'
import magenta from '../images/top/magenta.webp'
import orange from '../images/top/orange.webp'
import red from '../images/top/red.webp'
import violet from '../images/top/violet.webp'

/**
 * 照明の色がとなり合わないように並べる。最後の1枚は、スマホでは出さない（読み込みもしない）。
 * だれでも見られるページなので、公開中の活動報告に載っている写真だけを使う。
 * 差し替えるときは、顔を真ん中に置いて正方形に切り出す（スマホでは、真ん中の3割ほどだけが見える）
 */
const PHOTOS = [red, blue, orange, violet, green, magenta]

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
              loading={index === PHOTOS.length - 1 ? 'lazy' : undefined}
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
