'use client'

import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { suggestedTasks } from '../tasks.logic'
import type { ScheduleTask } from '../tasks.types'

/**
 * 準備を足すフォーム（管理者）。よくある準備を入れておく
 * @param existing いまある準備の名前
 */
export function AddTasksForm({ action, existing }: { action: FormAction; existing: string[] }) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  return (
    // 画面の準備が終わる前に押すと、ページが作り直される。そのときも結果が見えるように、開いておく
    <details className="fold" open={Boolean(state.error)}>
      <summary>準備を足す</summary>
      <form {...form}>
        <FormError message={state.error} />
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
  return (
    <details className="fold" open={Boolean(state.error || state.saved)}>
      <summary>担当を決める</summary>
      <form {...form}>
        <FormError message={state.error} />
        {state.saved && (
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
