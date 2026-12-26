import Image from 'next/image'
import { imagePublicBase } from '@/lib/storage-urls'

type Props = { url: string; alt: string; sizes: string; eager?: boolean; onLoad?: (event: React.SyntheticEvent<HTMLImageElement>) => void }

/** 写真1枚。自分の保存先の写真だけ、枠の大きさに合わせて小さくしたものを配る */
export function Photo({ url, alt, sizes, eager = false, onLoad }: Props) {
  const base = imagePublicBase()
  if (base && url.startsWith(`${base}/`)) return <Image src={url} alt={alt} fill sizes={sizes} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} onLoad={onLoad} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" onLoad={onLoad} />
}
