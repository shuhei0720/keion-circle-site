'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { AfterPartyChoice } from '@/features/schedule/components/AfterPartyChoice'
import { PlaceInput } from '@/features/schedule/components/PlaceInput'
import type { PastPlace, ScheduleKind } from '@/features/schedule/schedule.types'

type Props = {
  action: FormAction
  pollId: string
  /** この画面を開いたときの版 */
  version: string
  /** period は「何時から何時」、counts は ○△× の人数 */
  options: { id: string; period: string; counts: string }[]
  /** null なら、どれも選ばずに出す */
  defaultOptionId: string | null
  defaultKind: ScheduleKind
  defaultTitle: string
  defaultLocation: string
  defaultLocationUrl: string
  defaultAfterParty: boolean | null
  /** 前に使った場所 */
  places: PastPlace[]
}

/** 日程を確定するフォーム。日時を選び、題名と場所を確かめてから作る */
export function DecideForm({ action, pollId, version, options, defaultOptionId, defaultKind, defaultTitle, defaultLocation, defaultLocationUrl, defaultAfterParty, places }: Props) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  return (
    <form {...form} onKeyDown={ignoreEnter}>
      <FormError message={state.error} />
      <input type="hidden" name="baseVersion" value={version} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              日時<span className="required">必須</span>
            </th>
            <td>
              {options.map((option) => (
                <label key={option.id} style={{ display: 'block', padding: '5px 0' }}>
                  <input type="radio" name="optionId" value={option.id} defaultChecked={option.id === defaultOptionId} required /> <span className="no-break">{option.period}</span>　<span className="no-break">{option.counts}</span>
                </label>
              ))}
            </td>
          </tr>
          <tr>
            <th scope="row">種類</th>
            <td>
              <label style={{ marginRight: 16 }}>
                <input type="radio" name="kind" value="activity" defaultChecked={defaultKind === 'activity'} /> 練習
              </label>
              <label>
                <input type="radio" name="kind" value="event" defaultChecked={defaultKind === 'event'} /> ライブ
              </label>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="decide-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input id="decide-title" name="title" type="text" required maxLength={100} defaultValue={defaultTitle} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="decide-location">場所</label>
            </th>
            <td>
              <PlaceInput id="decide-location" defaultValue={defaultLocation} places={places} map={{ defaultUrl: defaultLocationUrl, shown: false }} />
              <span className="hint">あとで変更できます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">懇親会</th>
            <td>
              <AfterPartyChoice defaultValue={defaultAfterParty} />
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="作成中…">
          この日程に決める
        </SubmitButton>
        <Link href={`/polls/${pollId}`}>キャンセル</Link>
      </div>
    </form>
  )
}
