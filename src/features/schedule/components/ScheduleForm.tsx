'use client'

import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { OptionalPicker } from '@/components/OptionalPicker'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { saveScheduleAction } from '../schedule.actions'
import { KIND_LABEL } from '../schedule.logic'
import type { PastPlace, ScheduleKind, Song } from '../schedule.types'
import { AfterPartyChoice } from './AfterPartyChoice'
import { PlaceInput } from './PlaceInput'
import { PartsForm } from './SongFields'
import { SongsEditor } from './SongsEditor'

type ScheduleFormDefaults = {
  /** 編集のときだけ入る */
  id: string | null
  /** 編集のときだけ入る。画面を開いた時点の版（ほかの人の更新に気づくため） */
  version: string | null
  kind: ScheduleKind
  title: string
  /** `2027-01-11T19:00` 形式。未入力なら空文字 */
  date: string
  /** 終わりの時刻（`21:00` 形式）。決めていなければ空文字 */
  endTime: string
  /** 懇親会があるか。決まっていなければ null */
  afterParty: boolean | null
  location: string
  locationUrl: string
  content: string
  songs: Song[]
}

type Props = {
  defaults: ScheduleFormDefaults
  /** 前に使った場所 */
  places: PastPlace[]
  /** 担当に選べるメンバーの名前 */
  members: string[]
  /** このライブの、動画に付いた曲名。編集のときだけ */
  videoTitles?: string[]
  cancelHref: string
}

/** 予定（練習・ライブ）の登録・編集フォーム */
export function ScheduleForm({ defaults, places, members, videoTitles = [], cancelHref }: Props) {
  const [state, form] = useFormAction(saveScheduleAction, EMPTY_FORM_STATE)
  const editing = defaults.id !== null
  return (
    <>
      <form {...form} onKeyDown={ignoreEnter}>
        <FormError message={state.error} />
        {/* 名前を "id" にしない。form.id が隠し項目に置き換わり、押したボタンの値（公開か下書きか）が送られなくなる */}
        {defaults.id && <input type="hidden" name="targetId" value={defaults.id} />}
        {defaults.version && <input type="hidden" name="baseVersion" value={defaults.version} />}
        <input type="hidden" name="kind" value={defaults.kind} />
        <table className="form-table">
          <tbody>
            <tr>
              <th scope="row">種類</th>
              <td>{KIND_LABEL[defaults.kind]}</td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="schedule-title">題名</label>
                <span className="required">必須</span>
              </th>
              <td>
                <input id="schedule-title" name="title" type="text" required maxLength={100} defaultValue={defaults.title} placeholder={defaults.kind === 'event' ? '例: 春のライブ' : '例: 1月 定期練習'} />
              </td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="schedule-date">日時</label>
                <span className="required">必須</span>
              </th>
              <td>
                {/* 5分刻み（step）にしない。iPhone の選ぶ画面は刻みを無視するので、21:03 などを選ぶと、理由の分からないまま登録できなくなる */}
                <input id="schedule-date" name="date" type="datetime-local" required defaultValue={defaults.date} style={{ width: 'auto' }} />
                <span className="end-time">
                  〜
                  <OptionalPicker name="endTime" type="time" label="終わりの時刻" defaultValue={defaults.endTime} aria-label="終わりの時刻" />
                  <span className="meta">終わり（空けてもよい）</span>
                </span>
              </td>
            </tr>
            <tr>
              <th scope="row">
                <label htmlFor="schedule-location">場所</label>
              </th>
              <td>
                <PlaceInput id="schedule-location" defaultValue={defaults.location} placeholder="例: スタジオ ○○ 梅田店" places={places} map={{ defaultUrl: defaults.locationUrl, shown: true }} />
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
                <label htmlFor="schedule-content">内容</label>
              </th>
              <td>
                <TextArea id="schedule-content" name="content" rows={8} maxLength={10000} defaultValue={defaults.content} />
                <span className="hint">持ち物、集合時間など</span>
              </td>
            </tr>
            {defaults.kind === 'event' && (
              <tr>
                <th scope="row">課題曲</th>
                <td>
                  <SongsEditor name="songs" defaultSongs={defaults.songs} members={members} videoTitles={videoTitles} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="button-row">
          <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
            {editing ? '更新する' : '登録する'}
          </SubmitButton>
          <CancelLink href={cancelHref} />
        </div>
        <p className="meta">{editing ? 'これからの予定の日時か場所を変えると、メンバーにお知らせメールが届きます。' : 'これからの予定を登録すると、メンバーにお知らせメールが届きます。'}</p>
      </form>
      {defaults.kind === 'event' && <PartsForm />}
    </>
  )
}
