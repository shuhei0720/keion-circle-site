'use client'

import type { FormAction, FormState } from '@/lib/form-state'
import { CopyButton } from '@/components/CopyButton'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { lostResponseMessage } from '@/components/keepPageOnFailure'
import { useFormAction } from '@/components/useFormAction'

type Props = {
  /** その人だけの URL */
  url: string
  renewAction: FormAction
}

/** サイトの予定を、カレンダーアプリに登録する */
export function CalendarSubscribe({ url, renewAction }: Props) {
  const [state, form] = useFormAction<FormState>(
    async (prev, formData) => {
      try {
        return await renewAction(prev, formData)
      } catch (err) {
        // サーバーでは作り直しが済んでいると、出ている URL はもう使えない
        return { error: lostResponseMessage(err, '通信が切れました。URL が変わっていることがあります。ページを読み込み直してください。') }
      }
    },
    { error: null }
  )
  return (
    <section id="calendar">
      <h2 className="section-title">カレンダー</h2>
      <p>1回登録すると、サイトの予定がカレンダーに入ります。変更と取り消しも反映されます。</p>
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">iPhone</th>
            <td>
              <a className="btn" href={url.replace(/^https?:/, 'webcal:')}>
                iPhone のカレンダーに登録
              </a>
              <span className="hint">カレンダーが開いたら「検索」を押し、次の画面で右上の「✓」を押します。iOS 18 までは「照会」と「追加」です。予定が出るまで、1〜2分かかることがあります。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">Google</th>
            <td>
              <p>
                パソコンで <a href="https://calendar.google.com/">Google カレンダー</a> を開く。左の「他のカレンダー」の横の「＋」から「URL で追加」を選び、下の URL を貼る。一般公開の欄はオフのままにする。
              </p>
              <input type="text" readOnly value={url} aria-label="カレンダーの URL" onFocus={(event) => event.target.select()} />
              <p className="button-row">
                <CopyButton text={url}>URL をコピー</CopyButton>
              </p>
              <span className="hint">登録したあとは、スマホの Google カレンダーにも出ます。</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="meta">
        入るのは題名・日時・場所と、予定のページの URL です。反映は遅れます。Google では1日ほどかかることがあります。日時や場所の変更は、お知らせメールでも届きます。
      </p>
      <p className="meta">前に「カレンダーに追加」で1件ずつ入れた予定は、変わりません。登録したら消してください。</p>
      <form {...form} className="meta">
        <FormError message={state.error} />
        {state.saved && (
          <p className="note" role="status">
            URL を作り直しました。カレンダーに登録し直してください。
          </p>
        )}
        この URL を知っている人は、ログインしなくても予定を見られます。ほかの人に渡さないでください。{' '}
        <SubmitButton className="linklike" confirm={'URL を作り直しますか？\n前の URL で登録したカレンダーは、更新されなくなります。登録し直してください。'}>
          URL を作り直す
        </SubmitButton>
      </form>
    </section>
  )
}
