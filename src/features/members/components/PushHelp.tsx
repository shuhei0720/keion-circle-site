import type { PushStatus } from '../push-device'
import { ShareIcon } from './ShareIcon'

type Props = {
  status: PushStatus | null
  /** iPhone で、追加したサイトを開いたあとにすること */
  last: string
}

/** ホームの上に「設定する」が出ていない人の、最後の手順 */
export const PUSH_ON_PROFILE = 'マイページの「スマホの通知」で「この端末で受け取る」を押す'

export const PUSH_DENIED = 'この端末では、通知が止められています。端末の設定で、このサイトの通知を許可してください。そのあと、ページを読み込み直してください。'

/** 通知をそのままではオンにできない端末に、することを出す。オン・オフできる端末では何も出さない */
export function PushHelp({ status, last }: Props) {
  if (status === 'denied') return <p>{PUSH_DENIED}</p>
  if (status === 'unsupported') return <p>この画面では使えません。LINE などのアプリの中なら、ふだんのブラウザで開いてください。iPhone は iOS 16.4 から使えます。</p>
  if (status !== 'home-screen') return null
  return (
    <>
      <p>iPhone では、サイトをホーム画面に追加すると使えます（iOS 16.4 から）。</p>
      <ol className="step-list">
        <li>
          Safari の共有ボタン
          <ShareIcon />
          から「ホーム画面に追加」を選ぶ
          <span className="hint">ボタンが見当たらないときは「…」の中の「共有」。「ホーム画面に追加」は、「表示を増やす」を押すか一覧を下へ送ると出ます。</span>
        </li>
        <li>
          ホーム画面にできた「BOLD軽音」を開く
          <span className="hint">ログインの画面が出たら、登録したときと同じ方法でログインしてください。</span>
        </li>
        <li>{last}</li>
      </ol>
    </>
  )
}
