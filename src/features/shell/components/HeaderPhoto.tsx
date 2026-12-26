import narrow from '../images/band-narrow.webp'
import wide from '../images/band-wide.webp'

/**
 * 題名の帯の右側に出す、演奏の写真。顔がはっきり写っているので、ログインしている人にだけ見せる。
 * 差し替えるときは、同じ縦横の比で images/ の2枚を作り直す（観客が写り込まないように切り出す）
 */
export function HeaderPhoto() {
  return (
    <picture className="header-photo">
      <source media="(max-width: 760px)" srcSet={narrow.src} />
      {/* 大きさを合わせた写真を用意してあるので、縮小のサービスは通さない */}
      <img src={wide.src} alt="" width={wide.width} height={wide.height} fetchPriority="high" />
    </picture>
  )
}
