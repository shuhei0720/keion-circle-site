'use client'

import { isDoubleTap } from '@/components/double-tap'
import { toggleWithoutPopover } from '@/components/SubmitQuestion'

/** 長いコメントの「続き」。押すと全部を窓で開く。開くのはブラウザの標準の機能（popover） */
export function BoardMore({ id, name, text }: { id: string; name: string; text: string }) {
  // 「閉じる」を続けて2回押して、2回目が、窓の後ろの「入力する」に当たっても送らない
  const toggle = (event: React.MouseEvent) => {
    if (isDoubleTap(event)) return event.preventDefault()
    toggleWithoutPopover(id)
  }
  return (
    <>
      <button type="button" className="linklike board-more" aria-label={`${name} さんのコメントの続き`} popoverTarget={id} onClick={toggle}>
        続き
      </button>
      <span id={id} popover="auto" role="dialog" aria-label={`${name} さんのコメント`} className="ask-cover">
        <span className="ask">
          <span className="ask-title">{name}</span>
          <span className="ask-text">{text}</span>
          <span className="button-row">
            <button type="button" className="btn" popoverTarget={id} popoverTargetAction="hide" onClick={toggle}>
              閉じる
            </button>
          </span>
        </span>
      </span>
    </>
  )
}
