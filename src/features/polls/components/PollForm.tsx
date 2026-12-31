'use client'

import type { ComponentProps } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { OptionalPicker } from '@/components/OptionalPicker'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { AfterPartyChoice } from '@/features/schedule/components/AfterPartyChoice'
import { PlaceInput } from '@/features/schedule/components/PlaceInput'
import type { PastPlace, ScheduleKind } from '@/features/schedule/schedule.types'
import { savePollAction } from '../polls.actions'
import { CandidatePicker } from './CandidatePicker'

type PollFormDefaults = {
  /** 編集のときだけ入る */
  id: string | null
  /** 編集のときだけ入る。画面を開いた時点の版（ほかの人の更新に気づくため） */
  version: string | null
  title: string
  description: string
  kind: ScheduleKind
  location: string
  locationUrl: string
  /** 懇親会があるか。決まっていなければ null */
  afterParty: boolean | null
  /** `2027-01-05` 形式。なければ空文字 */
  deadline: string
  /** periodValue の形 */
  options: string[]
}

type Props = {
  defaults: PollFormDefaults
  /** 候補を選ぶカレンダーに出すもの */
  picker: Pick<ComponentProps<typeof CandidatePicker>, 'today' | 'busy' | 'answered' | 'recent'>
  /** 前に使った場所 */
  places: PastPlace[]
  cancelHref: string
}

/** 日程調整の作成・編集フォーム */
export function PollForm({ defaults, picker, places, cancelHref }: Props) {
  const [state, form] = useFormAction(savePollAction, EMPTY_FORM_STATE)
  const editing = defaults.id !== null

  return (
    <form {...form} onKeyDown={ignoreEnter}>
      <FormError message={state.error} />
      {/* 名前を "id" にしない。form.id が隠し項目に置き換わり、押したボタンの値（公開か下書きか）が送られなくなる */}
      {defaults.id && <input type="hidden" name="targetId" value={defaults.id} />}
      {defaults.version && <input type="hidden" name="baseVersion" value={defaults.version} />}
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="poll-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input id="poll-title" name="title" type="text" required maxLength={100} defaultValue={defaults.title} placeholder="例: 2月の練習" />
              <span className="hint">決まると予定の題名になります。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              候補の日時<span className="required">必須</span>
            </th>
            <td>
              <CandidatePicker defaults={defaults.options} {...picker} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-location">場所</label>
            </th>
            <td>
              <PlaceInput id="poll-location" defaultValue={defaults.location} placeholder="例: スタジオ ○○ 梅田店（未定なら空欄）" places={places} map={{ defaultUrl: defaults.locationUrl, shown: false }} />
            </td>
          </tr>
          <tr>
            <th scope="row">懇親会</th>
            <td>
              <AfterPartyChoice defaultValue={defaults.afterParty} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-deadline">回答の締切</label>
            </th>
            <td>
              <OptionalPicker id="poll-deadline" name="deadline" type="date" label="締切" defaultValue={defaults.deadline} />
              <span className="hint">任意。未回答の人には、前日にメールが届きます。締切を過ぎても、日程が決まるまでは回答できます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-description">説明</label>
            </th>
            <td>
              <TextArea id="poll-description" name="description" rows={5} maxLength={5000} defaultValue={defaults.description} />
              <span className="hint">内容や持ち物など。決まると予定の内容に入ります。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">予定の種類</th>
            <td>
              <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
                <label className="check">
                  <input type="radio" name="kind" value="activity" defaultChecked={defaults.kind === 'activity'} />
                  <span>練習（合宿・ゲネプロも）</span>
                </label>
                <label className="check">
                  <input type="radio" name="kind" value="event" defaultChecked={defaults.kind === 'event'} />
                  <span>ライブ</span>
                </label>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
          {editing ? '更新する' : '作成する'}
        </SubmitButton>
        <CancelLink href={cancelHref} />
      </div>
      {!editing && <p className="meta">作成するとメンバーにお知らせメールが届きます。</p>}
    </form>
  )
}
