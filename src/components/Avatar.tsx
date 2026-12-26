import Image from 'next/image'
import { imagePublicBase } from '@/lib/storage-urls'

/** メンバーのアイコン。未設定なら名前の1文字目を出す */
export function Avatar({ url, name, size = 32 }: { url: string | null; name: string | null; size?: number }) {
  const label = name?.trim() || '名前未設定'
  if (!url) {
    return (
      <span
        className="avatar"
        aria-hidden="true"
        style={{ width: size, height: size, lineHeight: `${size - 2}px`, textAlign: 'center', fontSize: Math.round(size * 0.45), color: 'var(--ink-soft)' }}
      >
        {/* 絵文字は2文字分あるので、slice で切ると壊れる */}
        {[...label][0]}
      </span>
    )
  }
  const base = imagePublicBase()
  // 自分の保存先の画像は、小さく変換したものを配る。それ以外はそのまま表示する
  if (base && url.startsWith(`${base}/`)) {
    return <Image className="avatar" src={url} alt="" width={size} height={size} sizes={`${size}px`} style={{ width: size, height: size }} />
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="avatar" src={url} alt="" width={size} height={size} loading="lazy" style={{ width: size, height: size }} />
}
