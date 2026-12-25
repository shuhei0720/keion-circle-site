import Image from 'next/image'
import { imagePublicBase } from '@/lib/storage-urls'

type Props = {
  urls: string[]
  /** 表示する枚数の上限。超えた分は「ほか N 枚」と出す */
  limit?: number
  /** 「ほか N 枚」の行き先 */
  moreHref?: string
}

/**
 * 写真の一覧。枠の大きさに合わせた小さな画像を配り、見える位置に来てから読み込む。
 * 押すと元の写真を別タブで開く。
 */
export function PhotoGrid({ urls, limit, moreHref }: Props) {
  if (urls.length === 0) return null
  const shown = limit ? urls.slice(0, limit) : urls
  const rest = urls.length - shown.length
  const base = imagePublicBase()
  return (
    <>
      <div className="photo-grid">
        {shown.map((url, index) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`写真 ${index + 1} を開く`}>
            {base && url.startsWith(`${base}/`) ? (
              <Image src={url} alt={`写真 ${index + 1}`} fill sizes="(max-width: 760px) 33vw, 160px" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={`写真 ${index + 1}`} loading="lazy" decoding="async" />
            )}
          </a>
        ))}
      </div>
      {rest > 0 && (
        <p className="meta">
          {moreHref ? <a href={moreHref}>ほか {rest} 枚の写真を見る »</a> : `ほか ${rest} 枚`}
        </p>
      )}
    </>
  )
}
