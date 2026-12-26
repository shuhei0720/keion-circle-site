import { Photo } from './Photo'

type Props = {
  urls: string[]
  /** この一覧より前にある枚数。番号は、その続きから数える */
  after?: number
  onRemove: (url: string) => void
  /** 指定すると、1枚目にするボタンが出る */
  onFirst?: (url: string) => void
}

/** 選んだ写真の一覧。1枚ずつ外せる */
export function PickedPhotos({ urls, after = 0, onRemove, onFirst }: Props) {
  if (urls.length === 0) return null
  return (
    <ul className="photo-grid" style={{ listStyle: 'none', padding: 0 }}>
      {urls.map((url, index) => (
        <li key={url} style={{ position: 'relative', aspectRatio: '1 / 1', border: '1px solid var(--rule)', borderRadius: 8, overflow: 'hidden', background: 'var(--shade)' }}>
          {/* 大きさの指定は、報告の画面（PhotoGrid）とそろえる。小さくした写真を使い回せる */}
          <Photo url={url} alt={`写真 ${after + index + 1}`} sizes="(max-width: 760px) 33vw, 240px" />
          {onFirst && index > 0 && (
            <button type="button" className="btn btn-small btn-over-photo" style={{ position: 'absolute', left: 4, top: 4 }} onClick={() => onFirst(url)} aria-label={`写真 ${after + index + 1} を1枚目にする`}>
              1枚目に
            </button>
          )}
          <button type="button" className="btn btn-small btn-over-photo" style={{ position: 'absolute', right: 4, bottom: 4 }} onClick={() => onRemove(url)} aria-label={`写真 ${after + index + 1} を外す`}>
            外す
          </button>
        </li>
      ))}
    </ul>
  )
}
