import type { ReactNode } from 'react'

type Props = {
  /** スマホの幅で、ボタンと並べて1行に収まる長さ（15文字まで）にする */
  title: string
  /** 右に置く「AIに頼む」。AI の機能が使えないときは無い */
  ask: ReactNode
}

/** 「やること」の種類ごとの帯 */
export function TodoNote({ title, ask }: Props) {
  return (
    <div className="note todo-note">
      <strong>{title}</strong>
      {ask}
    </div>
  )
}
