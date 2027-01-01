'use client'

import { useEffect, useRef, useState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { OptionalPicker } from '@/components/OptionalPicker'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { saveFeeSheetAction } from '../fees.actions'
import { SPLIT_UNIT, addGuestNames } from '../fees.logic'
import type { FeeDirection } from '../fees.types'

export type FeeFormMember = {
  id: string
  name: string
  chosen: boolean
  /** その人だけの金額。みんなと同じなら空文字 */
  amount: string
}

type Props = {
  defaults: {
    /** 編集のときだけ入る。version は、画面を開いた時点の版（ほかの人の更新に気づくため） */
    editing: { id: string; version: string } | null
    title: string
    direction: FeeDirection
    note: string
    /** `2027-01-05` 形式。なければ空文字 */
    deadline: string
    amount: string
    /** サイトに登録していない人。1行に1人 */
    guests: string
  }
  members: FeeFormMember[]
  /** 直すときの、もう済んだ人。ここでは変えられない */
  settled?: { id: string; label: string }[]
  /** 前回の表に入れた、登録していない人。作るときだけ */
  lastGuests?: string[]
  /** もとにした予定。選び直すと、題名と人だけを入れ直す（ほかの欄に書いた内容は残す） */
  chosenFrom?: string
  cancelHref: string
}

/** 集金の表の作成・編集フォーム */
export function FeeSheetForm({ defaults, members, settled = [], lastGuests = [], chosenFrom, cancelHref }: Props) {
  const [state, form] = useFormAction(saveFeeSheetAction, EMPTY_FORM_STATE)
  const { editing } = defaults
  const guests = useRef<HTMLTextAreaElement>(null)
  const people = useRef<HTMLUListElement>(null)
  const [chosen, setChosen] = useState(() => members.filter((member) => member.chosen).length)
  const boxes = () => [...people.current!.querySelectorAll<HTMLInputElement>('input[name="member"]')]
  const recount = () => setChosen(boxes().filter((box) => box.checked).length)
  function chooseAll(checked: boolean) {
    for (const box of boxes()) box.checked = checked
    recount()
  }
  // 画面の準備の前に押した分・入力の続きとして戻った分・もとにする予定を選び直した分を、数え直す
  useEffect(() => {
    setChosen(people.current!.querySelectorAll('input[name="member"]:checked').length)
  }, [chosenFrom])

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
            <th scope="row">種類</th>
            <td>
              <div className="fee-choices" role="radiogroup" aria-label="種類">
                <label className="check">
                  <input type="radio" name="direction" value="collect" defaultChecked={defaults.direction === 'collect'} />
                  <span>メンバーから集める</span>
                </label>
                <label className="check">
                  <input type="radio" name="direction" value="pay" defaultChecked={defaults.direction === 'pay'} />
                  <span>メンバーへ渡す</span>
                </label>
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="fee-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input key={chosenFrom} id="fee-title" name="title" type="text" required maxLength={100} defaultValue={defaults.title} placeholder="例: 1月のスタジオ代" />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="fee-amount">金額</label>
            </th>
            <td>
              <span className="fee-amount">
                <input id="fee-amount" name="amount" type="text" inputMode="numeric" autoComplete="off" maxLength={12} defaultValue={defaults.amount} /> 円
              </span>
              <div className="fee-choices" role="radiogroup" aria-label="金額の決め方">
                <label className="check">
                  <input type="radio" name="amountMode" value="each" defaultChecked />
                  <span>1人あたり</span>
                </label>
                <label className="check">
                  <input type="radio" name="amountMode" value="split" />
                  <span>合計。人数で割る</span>
                </label>
              </div>
              <span className="hint">割り切れないときは、{SPLIT_UNIT}円単位で切り上げます（渡すときは切り捨て）。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              人<span className="required">必須</span>
            </th>
            <td>
              <span className="hint">金額が違う人だけ、選んでから右の欄に入れます。</span>
              <p className="hint" style={{ margin: '6px 0 0' }}>
                {chosen}名を選択中
                <span className="sep">|</span>
                <button type="button" className="linklike" onClick={() => chooseAll(true)}>
                  全員を選ぶ
                </button>
                <span className="sep">|</span>
                <button type="button" className="linklike" onClick={() => chooseAll(false)}>
                  すべて外す
                </button>
              </p>
              <ul key={chosenFrom} ref={people} className="fee-people" onChange={recount}>
                {members.map((member) => (
                  <li key={member.id}>
                    <label className="check">
                      <input data-pinned type="checkbox" name="member" value={member.id} defaultChecked={member.chosen} />
                      <span>{member.name}</span>
                    </label>
                    {/* 選ぶまでは隠しておく（金額だけ入れて、選び忘れるのを防ぐ） */}
                    <span className="fee-amount">
                      <input name={`amount:${member.id}`} type="text" inputMode="numeric" autoComplete="off" maxLength={12} defaultValue={member.amount} aria-label={`${member.name} の金額`} /> 円
                    </span>
                  </li>
                ))}
              </ul>
            </td>
          </tr>
          {settled.length > 0 && (
            <tr>
              <th scope="row">済んだ人</th>
              <td>
                <ul className="line-list">
                  {settled.map((entry) => (
                    <li key={entry.id}>{entry.label}</li>
                  ))}
                </ul>
                <span className="hint">直すときは、先に表のページで取り消します。</span>
              </td>
            </tr>
          )}
          <tr>
            <th scope="row">
              <label htmlFor="fee-guests">登録していない人</label>
            </th>
            <td>
              {lastGuests.length > 0 && (
                <p className="past-choices">
                  <button type="button" className="btn btn-small" onClick={() => guests.current && (guests.current.value = addGuestNames(guests.current.value, lastGuests))}>
                    前回の人を入れる（{lastGuests.join('、')}）
                  </button>
                </p>
              )}
              <TextArea ref={guests} id="fee-guests" name="guests" rows={3} maxLength={4000} defaultValue={defaults.guests} placeholder={'山田\n鈴木 1500'} />
              <span className="hint">1行に1人。金額が違う人は、名前のあとに空白と金額を書きます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="fee-deadline">期限</label>
            </th>
            <td>
              <OptionalPicker id="fee-deadline" name="deadline" type="date" label="期限" defaultValue={defaults.deadline} />
              <span className="hint">任意。集めるときは、未払いの人へ前日にメールが届きます。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="fee-note">説明</label>
            </th>
            <td>
              <TextArea id="fee-note" name="note" rows={3} maxLength={2000} defaultValue={defaults.note} placeholder="例: 当日に現金で。PayPay でも可" />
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
      {!editing && <p className="meta">作成すると、選んだメンバーにお知らせメールが届きます。</p>}
    </form>
  )
}
