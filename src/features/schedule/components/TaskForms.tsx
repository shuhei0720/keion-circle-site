'use client'

import { useEffect, useState, type RefObject } from 'react'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE, type FormAction, type FormState } from '@/lib/form-state'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { suggestedTasks } from '../tasks.logic'
import type { ScheduleTask } from '../tasks.types'

/**
 * このフォームの結果が出たあとに、準備の欄のほかのフォームやボタンが押されたか。
 * 押されていたら、前の操作の知らせ（エラーや「保存しました」）を、出したままにしない
 * @param state このフォームの結果。新しい結果が届いたら、また出す
 */
function useOutdated(form: RefObject<HTMLFormElement | null>, state: FormState): boolean {
  const [outdated, setOutdated] = useState<FormState | null>(null)
  useEffect(() => {
    const own = form.current
    const section = own?.closest('section')
    if (!own || !section) return
    const mark = (event: Event) => {
      if (event.target !== own) setOutdated(state)
    }
    section.addEventListener('submit', mark)
    return () => section.removeEventListener('submit', mark)
  }, [form, state])
  return outdated === state
}

/**
 * 準備を足すフォーム（管理者）。よくある準備を入れておく
 * @param existing いまある準備の名前
 */
export function AddTasksForm({ action, existing }: { action: FormAction; existing: string[] }) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  const outdated = useOutdated(form.ref, state)
  // 断られたら、知らせが見えるように開く（画面の準備が終わる前に押して、ページが作り直されたときも）。
  // そのあとに足せても、閉じない（断られずに足せたときと、同じにする）。閉じるのは、押した人だけ
  const [open, setOpen] = useState(Boolean(state.error))
  const [seen, setSeen] = useState(state)
  if (seen !== state) {
    setSeen(state)
    if (state.error) setOpen(true)
  }
  return (
    <details className="fold" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>準備を足す</summary>
      <form {...form}>
        <FormError message={outdated ? null : state.error} />
        <label htmlFor="task-titles">準備（1行に1つ）</label>
        <TextArea id="task-titles" name="titles" rows={3} required defaultValue={suggestedTasks(existing).join('\n')} />
        <div className="button-row">
          <SubmitButton pendingLabel="保存中">足す</SubmitButton>
        </div>
      </form>
    </details>
  )
}

type AssignProps = {
  action: FormAction
  /** まだ済んでいない準備 */
  tasks: ScheduleTask[]
  members: PersonRef[]
}

/** 担当をまとめて決めるフォーム（管理者） */
export function AssignTasksForm({ action, tasks, members }: AssignProps) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  const outdated = useOutdated(form.ref, state)
  return (
    <details className="fold" open={Boolean(state.error || state.saved)}>
      <summary>担当を決める</summary>
      <form {...form}>
        <FormError message={outdated ? null : state.error} />
        {state.saved && !outdated && (
          <p className="note" role="status">
            担当を保存しました。
          </p>
        )}
        <table className="form-table">
          <tbody>
            {tasks.map(({ id, title, assignee }) => (
              <tr key={id}>
                <th scope="row">
                  <label htmlFor={`task-${id}`}>{title}</label>
                </th>
                <td>
                  <input type="hidden" name="task" value={id} />
                  <input type="hidden" name={`from:${id}`} value={assignee?.id ?? ''} />
                  {/* 担当が変わったら、欄を作り直して、いまの担当を選んだ状態にする */}
                  <select key={assignee?.id ?? ''} id={`task-${id}`} name={`to:${id}`} defaultValue={assignee?.id ?? ''}>
                    <option value="">未定</option>
                    {assignee && !members.some((member) => member.id === assignee.id) && <option value={assignee.id}>{displayName(assignee)}</option>}
                    {members.map((member) => (
                      <option key={member.id} value={member.id}>
                        {displayName(member)}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="meta">新しく担当になった人に、お知らせメールが届きます。</p>
        <div className="button-row">
          <SubmitButton pendingLabel="保存中">担当を保存する</SubmitButton>
        </div>
      </form>
    </details>
  )
}
