import Link from 'next/link'
import { SITE_DESC } from '../shell.logic'
import amberGuitar from '../images/top/amber-guitar.webp'
import blueBass from '../images/top/blue-bass.webp'
import blueGuitar from '../images/top/blue-guitar.webp'
import blueSmile from '../images/top/blue-smile.webp'
import magentaVocal from '../images/top/magenta-vocal.webp'
import orangeGuitar from '../images/top/orange-guitar.webp'
import redDrums from '../images/top/red-drums.webp'
import redGuitar from '../images/top/red-guitar.webp'
import redVocal from '../images/top/red-vocal.webp'
import violetVocal from '../images/top/violet-vocal.webp'

/**
 * ライブに出た人を、1人1枚で全員並べる（同じ人を2回出さない）。照明の色がとなり合わないようにする。
 * 広い画面では1列、狭い画面では2段になる。
 * だれでも見られるページなので、公開中の活動報告に載っている写真だけを使う。
 * 差し替えるときは、顔を横の真ん中・上から4割の高さに置いて、縦長（3:4）に切り出す
 */
const ROWS = [
  [redGuitar, blueBass, orangeGuitar, violetVocal, redVocal],
  [blueGuitar, magentaVocal, amberGuitar, redDrums, blueSmile],
]

/** ログインしていない人のトップの帯。ライブの写真・題名・ログインの入り口 */
export function TopHeader() {
  return (
    <header className="top-header">
      <div className="top-photos" aria-hidden="true">
        {ROWS.map((photos, row) => (
          <div key={row} className="top-row">
            {photos.map((photo, index) => (
              <span key={photo.src} style={{ '--i': row * photos.length + index } as React.CSSProperties}>
                {/* 大きさを合わせた写真を用意してあるので、縮小のサービスは通さない */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.src} alt="" width={photo.width} height={photo.height} fetchPriority={row === 0 && index < 3 ? 'high' : undefined} />
              </span>
            ))}
          </div>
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
