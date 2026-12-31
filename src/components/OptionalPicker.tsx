'use client'

import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { emptyPicker } from '@/lib/empty-picker'

type Props = Omit<ComponentProps<'input'>, 'type' | 'defaultValue' | 'onChange'> & {
  type: 'date' | 'time'
  defaultValue: string
  /** 「消す」の読み上げに使う、欄の名前。aria-label にすると、欄をラベルで探す試しと使い方の動画が、ボタンも拾う */
  label: string
}

/**
 * 空けてもよい、日付・時刻の欄。入っているときだけ、横に「消す」を出す。
 * iPhone の選ぶ画面では空にできない（「リセット」は、開いたときの値に戻る）。
 * 保存すると別のページへ移るフォームで使う。同じ画面に留まって欄が元に戻るフォームでは、戻ったあとに読み直す処理が要る
 */
export function OptionalPicker({ label, defaultValue, ...props }: Props) {
  const box = useRef<HTMLSpanElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [isFilled, setFilled] = useState(defaultValue !== '')
  const read = () => setFilled(field.current!.value !== '')

  // 入力の続き（KeepInput）は、画面の準備のときに、知らせを出さずに欄へ入る
  useEffect(() => setFilled(field.current!.value !== ''), [])

  function clear() {
    emptyPicker(field.current!)
    read()
    // 押したボタンは消える。欄へ移すと、iPhone では選ぶ画面が開いて、今の時刻が入る
    box.current!.focus({ preventScroll: true })
  }

  return (
    <span className="clearable" ref={box} tabIndex={-1}>
      <input ref={field} defaultValue={defaultValue} onChange={read} {...props} />
      {isFilled && (
        <button type="button" className="btn btn-small" onClick={clear}>
          <span className="sr-only">{label}を</span>消す
        </button>
      )}
    </span>
  )
}
