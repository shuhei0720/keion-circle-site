'use client'

import { useRef } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { cutText } from '@/lib/text'
import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { OptionalPicker } from '@/components/OptionalPicker'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { saveSongPollAction } from '../songs.actions'
import { EventSelect, type EventChoice } from './EventSelect'

type Props = {
  defaults: {
    /** 編集のときだけ入る。version は、画面を開いた時点の版（ほかの人の更新に気づくため） */
    editing: { id: string; version: string } | null
    title: string
    description: string
    /** `2027-01-05` 形式。なければ空文字 */
    deadline: string
    eventId: string
  }
  events: EventChoice[]
  /** 引き継げる、前回選ばれなかった候補。作るときだけ */
  carryOver?: { title: string; count: number } | null
  cancelHref: string
}

const titleOf = (event: EventChoice) => cutText(`${event.title}の曲`, 100)

/** 曲の投票の作成・編集フォーム */
export function SongPollForm({ defaults, events, carryOver, cancelHref }: Props) {
  const [state, form] = useFormAction(saveSongPollAction, EMPTY_FORM_STATE)
  const { editing } = defaults
  const title = useRef<HTMLInputElement>(null)
  // ライブから入れた題名。自分で打ち直した題名は、変えない
  const filled = useRef('')

  function fillTitle(event: EventChoice | undefined) {
    // 作るときは、入力の続きで戻った題名かもしれないので、どのライブの題名でも、入れたものとみなす
    const automatic = ['', filled.current, ...(editing ? [] : events.map(titleOf))]
    if (!title.current || !automatic.includes(title.current.value)) return
    filled.current = event ? titleOf(event) : ''
    title.current.value = filled.current
  }

  return (
    <form {...form} onKeyDown={ignoreEnter}>
      <FormError message={state.error} />
      {editing && (
        <>
          <input type="hidden" name="targetId" value={editing.id} />
          <input type="hidden" name="baseVersion" value={editing.version} />
        </>
      )}
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="song-event">ライブ</label>
            </th>
            <td>
              <EventSelect events={events} defaultValue={defaults.eventId} emptyLabel="あとで選ぶ" onPick={fillTitle} />
              <span className="hint">曲が決まると、このライブの課題曲に入ります。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input ref={title} id="poll-title" name="title" type="text" required maxLength={100} defaultValue={defaults.title} placeholder="例: 春のライブの曲" />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-deadline">投票の締切</label>
            </th>
            <td>
              <OptionalPicker id="poll-deadline" name="deadline" type="date" label="締切" defaultValue={defaults.deadline} />
              <span className="hint">任意。未投票の人には、前日にメールが届きます。締切を過ぎても、曲が決まるまでは投票できます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-description">説明</label>
            </th>
            <td>
              <TextArea id="poll-description" name="description" rows={4} maxLength={2000} defaultValue={defaults.description} />
            </td>
          </tr>
          {carryOver && (
            <tr>
              <th scope="row">前回の候補</th>
              <td>
                <label className="check">
                  <input type="checkbox" name="carryOver" defaultChecked />
                  <span>
                    「{carryOver.title}」で選ばれなかった{carryOver.count}曲を、候補に入れておく
                  </span>
                </label>
              </td>
            </tr>
          )}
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
