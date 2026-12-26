import { lineShareUrl } from '@/lib/in-app-browser'
import { CopyButton } from './CopyButton'

type Props = {
  text: string
  /** LINE に渡す文面を短くするときだけ指定する（URL に入れて渡すので、長いと開けないことがある） */
  lineText?: string
  /** LINE の「送る相手を選ぶ」画面を開くボタンの名前 */
  lineLabel: string
  copyLabel: string
}

/** 文面を、LINE で送るボタンとコピーするボタンの組。LINE のほうは、パソコン版では動かないのでスマホにだけ出す（buttons.css の .send-line） */
export function ShareButtons({ text, lineText = text, lineLabel, copyLabel }: Props) {
  return (
    <>
      <a href={lineShareUrl(lineText)} className="btn send-line">
        {lineLabel}
      </a>
      <CopyButton text={text} className="btn">
        {copyLabel}
      </CopyButton>
    </>
  )
}
