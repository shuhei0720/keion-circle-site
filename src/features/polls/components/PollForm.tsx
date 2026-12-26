'use client'

import Link from 'next/link'
import { useState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import type { ScheduleKind } from '@/features/schedule/schedule.types'
import { savePollAction } from '../polls.actions'
import { MAX_OPTIONS } from '../polls.logic'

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
  /** `2027-01-05` 形式。なければ空文字 */
  deadline: string
  /** `2027-01-11T19:00` 形式 */
  options: string[]
}

type Row = { key: number; value: string }

/** `2027-01-11T19:00` に日数を足す（入力欄の文字列のまま計算する。時刻は変えない） */
function shiftDays(value: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value)
  if (!match) return ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
  return `${date.toISOString().slice(0, 10)}T${match[4]}`
}

/** 日程調整の作成・編集フォーム */
export function PollForm({ defaults, cancelHref }: { defaults: PollFormDefaults; cancelHref: string }) {
  const [state, form] = useFormAction(savePollAction, EMPTY_FORM_STATE)
  const [rows, setRows] = useState<Row[]>(() => (defaults.options.length > 0 ? defaults.options : ['']).map((value, key) => ({ key, value })))
  const [nextKey, setNextKey] = useState(Math.max(1, defaults.options.length))
  const editing = defaults.id !== null
  const last = rows.at(-1)?.value ?? ''
  const full = rows.length >= MAX_OPTIONS

  function add(value: string) {
    setRows((current) => [...current, { key: nextKey, value }])
    setNextKey((n) => n + 1)
  }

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
              {rows.map((row, index) => (
                <div key={row.key} style={{ display: 'flex', gap: 6, marginBottom: 6, alignItems: 'center' }}>
                  <input
                    type="datetime-local"
                    name="options"
                    aria-label={`候補 ${index + 1}`}
                    value={row.value}
                    onChange={(event) => setRows((current) => current.map((r) => (r.key === row.key ? { ...r, value: event.target.value } : r)))}
                    style={{ width: 'auto', flex: '0 1 auto', minWidth: 0 }}
                  />
                  {rows.length > 1 && (
                    <button type="button" className="btn btn-small" onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))} aria-label={`候補 ${index + 1} を外す`}>
                      外す
                    </button>
                  )}
                </div>
              ))}
              <div className="button-row">
                <button type="button" className="btn btn-small" onClick={() => add('')} disabled={full}>
                  候補を追加
                </button>
                <button type="button" className="btn btn-small" onClick={() => add(shiftDays(last, 1))} disabled={full || !last}>
                  翌日の同じ時刻を追加
                </button>
                <button type="button" className="btn btn-small" onClick={() => add(shiftDays(last, 7))} disabled={full || !last}>
                  1週間後の同じ時刻を追加
                </button>
              </div>
              {editing && <span className="hint">外した候補への回答は消えます。</span>}
            </td>
          </tr>
          <tr>
            <th scope="row">予定の種類</th>
            <td>
              <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
                <label className="check">
                  <input type="radio" name="kind" value="activity" defaultChecked={defaults.kind === 'activity'} />
                  <span>活動（練習など）</span>
                </label>
                <label className="check">
                  <input type="radio" name="kind" value="event" defaultChecked={defaults.kind === 'event'} />
                  <span>イベント（発表会など）</span>
                </label>
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-location">場所</label>
            </th>
            <td>
              <input id="poll-location" name="location" type="text" maxLength={100} defaultValue={defaults.location} placeholder="例: スタジオ ○○ 梅田店（未定なら空欄）" />
              <input type="hidden" name="locationUrl" value={defaults.locationUrl} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-deadline">回答の締切</label>
            </th>
            <td>
              <input id="poll-deadline" name="deadline" type="date" defaultValue={defaults.deadline} style={{ width: 'auto' }} />
              <span className="hint">任意。締切を過ぎても、日程が決まるまでは回答できます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="poll-description">説明</label>
            </th>
            <td>
              <textarea id="poll-description" name="description" rows={5} maxLength={5000} defaultValue={defaults.description} />
              <span className="hint">内容や持ち物など。決まると予定の内容に入ります。</span>
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
          {editing ? '更新する' : '作成する'}
        </SubmitButton>
        <Link href={cancelHref}>キャンセル</Link>
      </div>
      {!editing && <p className="meta">作成するとメンバーにお知らせメールが届きます。</p>}
    </form>
  )
}
