import type { ReactNode } from 'react'

/** 文字の代わりに出す絵文字か絵。label は、読み上げと、マウスを乗せたときに出る言葉 */
export function Mark({ emoji, label }: { emoji: ReactNode; label: string }) {
  return (
    <span role="img" aria-label={label} title={label} className="nowrap">
      {emoji}
    </span>
  )
}
