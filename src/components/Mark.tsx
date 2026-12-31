import type { ReactNode } from 'react'

/** 文字の代わりに出す絵文字か絵。label は、読み上げと、マウスを乗せたときに出る言葉。wrap は、長い印（書いた楽器の名前）を途中で折り返すとき */
export function Mark({ emoji, label, wrap = false }: { emoji: ReactNode; label: string; wrap?: boolean }) {
  return (
    <span role="img" aria-label={label} title={label} className={wrap ? 'long-mark' : 'nowrap'}>
      {emoji}
    </span>
  )
}
