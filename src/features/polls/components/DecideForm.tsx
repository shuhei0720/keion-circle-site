'use client'

import Link from 'next/link'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import type { ScheduleKind } from '@/features/schedule/schedule.types'
import { decidePollAction } from '../polls.actions'

type Props = {
  pollId: string
  options: { id: string; label: string }[]
  defaultOptionId: string
  defaultKind: ScheduleKind
  defaultTitle: string
  defaultLocation: string
}

/** 日程を確定するフォーム。日時を選び、予定の題名と場所を確かめてから作る */
export function DecideForm({ pollId, options, defaultOptionId, defaultKind, defaultTitle, defaultLocation }: Props) {
  const [state, form] = useFormAction(decidePollAction.bind(null, pollId), EMPTY_FORM_STATE)
  return (
    <form {...form}>
      <FormError message={state.error} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">決める日時</th>
            <td>
              {options.map((option) => (
                <label key={option.id} style={{ display: 'block', padding: '5px 0' }}>
                  <input type="radio" name="optionId" value={option.id} defaultChecked={option.id === defaultOptionId} required /> {option.label}
                </label>
              ))}
            </td>
          </tr>
          <tr>
            <th scope="row">作る予定の種類</th>
            <td>
              <label style={{ marginRight: 16 }}>
                <input type="radio" name="kind" value="activity" defaultChecked={defaultKind === 'activity'} /> 活動
              </label>
              <label>
                <input type="radio" name="kind" value="event" defaultChecked={defaultKind === 'event'} /> イベント
              </label>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="decide-title">予定の題名</label>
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
              <input id="decide-location" name="location" type="text" maxLength={100} defaultValue={defaultLocation} />
              <span className="hint">あとから予定の編集でも変えられます。</span>
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="作成中…">
          この日程で予定を作る
        </SubmitButton>
        <Link href={`/polls/${pollId}`}>やめる</Link>
      </div>
    </form>
  )
}
