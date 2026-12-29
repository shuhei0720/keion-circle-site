import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { ActionForm } from '@/components/ActionForm'
import { KeepInput } from '@/components/KeepInput'
import { SubmitButton } from '@/components/SubmitButton'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { addTasksAction, assignTasksAction, deleteTaskAction, finishTaskAction, joinTaskAction } from '../tasks.actions'
import { canFinishTask } from '../tasks.logic'
import type { ScheduleTarget, ScheduleTask } from '../tasks.types'
import { AddTasksForm, AssignTasksForm } from './TaskForms'

type Props = {
  target: ScheduleTarget
  tasks: ScheduleTask[]
  viewer: Actor
  /** 担当に選べるメンバー */
  members: PersonRef[]
}

/** 予定の準備と担当。足す・担当を決める・削除は管理者だけ */
export function ScheduleTasks({ target, tasks, viewer, members }: Props) {
  const admin = isAdminRole(viewer.role)
  if (tasks.length === 0 && !admin) return null
  const open = tasks.filter((task) => !task.doneAt)
  return (
    <section id="tasks">
      <h2 className="section-title">準備</h2>
      {tasks.length === 0 ? (
        <p className="meta">なし</p>
      ) : (
        <ul className="line-list">
          {tasks.map((task) => (
            <li key={task.id} className="task-row">
              <div>
                {task.doneAt && <span className="tag">済み</span>} {task.title}
                <div className="meta">担当: {task.assignee ? <Link href={`/users/${task.assignee.id}`}>{displayName(task.assignee)}</Link> : '未定'}</div>
              </div>
              <TaskButtons target={target} task={task} viewer={{ id: viewer.id, isAdmin: admin }} />
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <KeepInput name="tasks" userId={viewer.id} notice="new">
          <AddTasksForm action={addTasksAction.bind(null, target)} existing={tasks.map((task) => task.title)} />
        </KeepInput>
      )}
      {admin && open.length > 0 && (
        <KeepInput name="assign" userId={viewer.id} notice="edit">
          <AssignTasksForm action={assignTasksAction.bind(null, target)} tasks={open} members={members} />
        </KeepInput>
      )}
    </section>
  )
}

function TaskButtons({ target, task, viewer }: { target: ScheduleTarget; task: ScheduleTask; viewer: { id: string; isAdmin: boolean } }) {
  const { id, title, assignee, doneAt } = task
  return (
    <div className="button-row">
      {!doneAt && !assignee && (
        <ActionForm action={joinTaskAction.bind(null, target, id, true)}>
          <SubmitButton className="btn btn-small" ariaLabel={`「${title}」の担当に入る`}>
            担当に入る
          </SubmitButton>
        </ActionForm>
      )}
      {canFinishTask(viewer, task) && (
        <ActionForm action={finishTaskAction.bind(null, target, id, !doneAt)}>
          <SubmitButton className={doneAt ? 'linklike' : 'btn btn-small'} ariaLabel={doneAt ? `「${title}」の済みを取り消す` : `「${title}」を済みにする`}>
            {doneAt ? '取り消す' : '済みにする'}
          </SubmitButton>
        </ActionForm>
      )}
      {!doneAt && assignee?.id === viewer.id && (
        <ActionForm action={joinTaskAction.bind(null, target, id, false)}>
          <SubmitButton className="linklike" ariaLabel={`「${title}」の担当から外れる`}>
            外れる
          </SubmitButton>
        </ActionForm>
      )}
      {viewer.isAdmin && (
        <ActionForm action={deleteTaskAction.bind(null, target, id)}>
          <SubmitButton className="linklike danger" confirm={{ text: `「${title}」を削除しますか？`, yes: '削除する' }} ariaLabel={`「${title}」を削除`}>
            削除
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  )
}
