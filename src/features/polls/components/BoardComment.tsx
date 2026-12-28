import type { CSSProperties } from 'react'
import { commentLines, shownComment, uprightParts } from '../comment.logic'
import { BoardMore } from './BoardMore'

type Props = {
  id: string
  name: string
  text: string
  /** スマホで縦書きにしたときの、1行の長さ（文字） */
  line: number
}

/** 日程の表の中のコメント。長いものは途中まで出し、「続き」を押すと全部を窓で開く */
export function BoardComment({ id, name, text, line }: Props) {
  const { shown, more } = shownComment(text)
  return (
    <>
      <span className="board-comment" style={{ '--line': `${line}em`, '--lines': commentLines(shown, line) } as CSSProperties}>
        {uprightParts(shown).map(({ part, upright }, index) => (upright ? <span key={index}>{part}</span> : part))}
      </span>
      {more && <BoardMore id={id} name={name} text={text} />}
    </>
  )
}
