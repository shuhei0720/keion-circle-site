import Link from 'next/link'
import { Photo } from '@/features/media/components/Photo'
import { albumTiles } from '../post-digest'

type Props = {
  title: string
  href: string
  images: string[]
  /** 動画の静止画 */
  posterUrls: string[]
  /** はじめから画面に見えている報告か（写真を先に読み込む） */
  eager: boolean
}

/** 活動報告の一覧に出す写真。1枚目を大きく、残りを小さく並べる。押すと報告を開く */
export function PostAlbum({ title, href, images, posterUrls, eager }: Props) {
  const { tiles, rest } = albumTiles(images, posterUrls)
  if (tiles.length === 0) return null
  return (
    <div className="album" data-count={tiles.length}>
      {tiles.map((tile, index) => (
        <Link key={tile.url} href={href} aria-label={tile.kind === 'photo' ? `${title}の写真 ${index + 1} を見る` : `${title}の動画を見る`}>
          <Photo url={tile.url} alt="" sizes={index === 0 ? '(max-width: 760px) 66vw, 480px' : '(max-width: 760px) 33vw, 240px'} eager={eager && index === 0} />
          {tile.kind === 'video' && (
            <span className="play-mark" aria-hidden="true">
              ▶
            </span>
          )}
          {rest > 0 && index === tiles.length - 1 && <span className="album-rest">+{rest}</span>}
        </Link>
      ))}
    </div>
  )
}
