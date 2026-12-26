'use client'

import Image from 'next/image'
import { useState } from 'react'
import { imagePublicBase } from '@/lib/storage-urls'

type Props = { url: string; alt: string; sizes: string; eager?: boolean; onLoad?: (event: React.SyntheticEvent<HTMLImageElement>) => void }

/** 写真1枚。自分の保存先の写真だけ、枠の大きさに合わせて小さくしたものを配る */
export function Photo({ url, alt, sizes, eager = false, onLoad }: Props) {
  // 小さくする処理が使えないとき（無料枠を使い切ったなど）は、元の写真をそのまま出す
  const [failed, setFailed] = useState(false)
  const base = imagePublicBase()
  if (base && url.startsWith(`${base}/`) && !failed)
    return <Image src={url} alt={alt} fill sizes={sizes} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} onLoad={onLoad} onError={() => setFailed(true)} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" onLoad={onLoad} />
}
