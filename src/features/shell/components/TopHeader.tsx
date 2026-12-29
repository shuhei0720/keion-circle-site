import Link from 'next/link'
import { imagePublicBase } from '@/lib/storage-urls'
import { SITE_DESC } from '../shell.logic'

/**
 * ライブで演奏している写真を、照明の色が虹の順（赤・橙・緑・青・紫）になるように並べる。
 * 同じ人を2回出さない。自撮りや集合写真は使わない。
 * だれでも見られるページなので、公開中の活動報告に載っている写真だけを使う。
 * 人の写真はリポジトリに入れないので、写真の保存先（avatars バケット）の top フォルダに置いてある。
 * 差し替えるときは、顔を横の真ん中・上から4割の高さに置いて、縦長（600×800）に切り出す（スマホでは、真ん中の3割ほどだけが見える）。
 * 置き方は docs/maintainers.md。保存先に無い名前を書いてもテストは通るので、先に置いて、開けるのを見てから替える
 */
const PHOTOS = ['red', 'orange', 'green', 'blue', 'violet'].map((color) => `top/${color}-20261229.webp`)

/** ログインしていない人のトップの帯。ライブの写真・題名・ログインの入り口 */
export function TopHeader() {
  const base = imagePublicBase()
  return (
    <header className="top-header">
      <div className="top-photos" aria-hidden="true">
        {/* 背景で出す。img だと、保存先が止まったときに iPhone で「?」の印が出る */}
        {PHOTOS.map((photo, index) => (
          <span key={photo} style={{ '--i': index, backgroundImage: base && `url("${base}/${photo}")` } as React.CSSProperties}>
            {/* 背景の写真は見つかるのが遅いので、先に取りに行かせる */}
            {base && <link rel="preload" as="image" href={`${base}/${photo}`} fetchPriority={index < 3 ? 'high' : undefined} />}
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
