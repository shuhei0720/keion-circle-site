// 予定の準備を足す・担当を決める・済みにする道具。外す・取り消す・削除は渡さない（docs/adr/0006-assistant-never-deletes.md）。
import { ValidationError } from '@/lib/errors'
import { isAdminRole } from '@/lib/roles'
import { displayName } from '@/features/members/members.types'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { getSchedule } from '@/features/schedule/schedule.service'
import { USUAL_TASKS, canAssignTask, canFinishTask } from '@/features/schedule/tasks.logic'
import { addScheduleTasks, assignScheduleTasks, finishScheduleTask, listScheduleTasks, notifyTasksAssigned, readNewTasks } from '@/features/schedule/tasks.service'
import { findMembersByName } from './member-names'
import { dateLabel, requiredKind } from './schedule.tools'
import { ID_SCHEMA, KIND_SCHEMA, optionalText, requiredText, textList, type AssistantTool, type ToolContext, type ToolInput } from './tool'

const TASK_SCHEMA = { type: 'string', description: '準備の名前。get_schedule の tasks の title のとおりに書く' }

/** 予定と、名前で指定された準備を読む */
async function loadTask({ actor }: ToolContext, input: ToolInput) {
  const schedule = await getSchedule(actor, requiredKind(input), requiredText(input, 'id'))
  const target = { kind: schedule.kind, id: schedule.id }
  const title = requiredText(input, 'task')
  const task = (await listScheduleTasks(actor, target)).find((row) => row.title === title)
  if (!task) throw new ValidationError(`「${title}」という準備はありません。get_schedule で調べてください`)
  return { schedule, target, task, href: `${schedulePath(target.kind, target.id)}#tasks`, viewer: { id: actor.id, isAdmin: isAdminRole(actor.role) } }
}

export const scheduleTaskTools: AssistantTool[] = [
  {
    name: 'add_schedule_tasks',
    description: `予定に準備（${USUAL_TASKS.join('・')}など）を足す。担当は、足したあとに assign_schedule_task で決める。実行の前に、画面で利用者の確認が入る。`,
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, titles: { type: 'array', items: { type: 'string' }, description: '準備の名前。1つ100文字まで' } },
    required: ['kind', 'id', 'titles'],
    adminOnly: true,
    status: '準備の追加を準備中',
    writes: true,
    prepare: async ({ actor }, input) => {
      const schedule = await getSchedule(actor, requiredKind(input), requiredText(input, 'id'))
      const target = { kind: schedule.kind, id: schedule.id }
      const text = (textList(input, 'titles') ?? []).join('\n')
      const titles = await readNewTasks(actor, target, text)
      return {
        confirm: { title: '予定に準備を足す', rows: [{ label: '予定', value: `${schedule.title}\n${dateLabel(schedule)}` }, { label: '準備', value: titles.join('\n') }], warnings: [] },
        run: async () => {
          const added = await addScheduleTasks(actor, target, text)
          return { result: { ok: true, added }, done: { label: `「${schedule.title}」に準備を${added.length}つ足しました`, href: `${schedulePath(target.kind, target.id)}#tasks` } }
        },
      }
    },
  },
  {
    name: 'assign_schedule_task',
    description: '予定の準備の担当を決める。member を省くと、頼んだ人が担当になる。ほかの人を担当にする・担当を替えるのは管理者だけで、担当になった人にお知らせメールが届く。担当から外すことはできない。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, task: TASK_SCHEMA, member: { type: 'string', description: '担当にするメンバーの名前。頼んだ人自身なら省く' } },
    required: ['kind', 'id', 'task'],
    status: '担当の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { schedule, target, task, href, viewer } = await loadTask(ctx, input)
      if (task.doneAt) throw new ValidationError(`「${task.title}」は、もう済んでいます`)
      const name = optionalText(input, 'member')
      const member = name ? (await findMembersByName([name]))[0] : ctx.actor
      const change = { taskId: task.id, from: task.assignee?.id ?? null, to: member.id }
      if (change.from === change.to) throw new ValidationError(`「${task.title}」の担当は、もう ${displayName(member)} さんです`)
      if (!canAssignTask(viewer, change)) throw new ValidationError(change.from ? 'もう担当がいます。担当を替えるのは管理者だけです' : 'ほかの人を担当にできるのは管理者だけです')
      return {
        confirm: {
          title: '準備の担当を決める',
          rows: [
            { label: '予定', value: `${schedule.title}\n${dateLabel(schedule)}` },
            { label: '準備', value: task.title },
            { label: '担当', value: `${task.assignee ? displayName(task.assignee) : '未定'} → ${displayName(member)}` },
          ],
          warnings: member.id === ctx.actor.id ? [] : ['担当になった人にお知らせメールが届きます'],
        },
        run: async () => {
          const assigned = await assignScheduleTasks(ctx.actor, target, [change])
          ctx.defer('schedule.task.notify', () => notifyTasksAssigned(ctx.actor.id, target, assigned))
          return { result: { ok: true }, done: { label: `「${task.title}」の担当を ${displayName(member)} さんにしました`, href } }
        },
      }
    },
  },
  {
    name: 'finish_schedule_task',
    description: '予定の準備を済みにする。できるのは担当の人と管理者だけ。取り消すことはできない（予定の画面から）。実行の前に、画面で利用者の確認が入る。',
    properties: { kind: KIND_SCHEMA, id: ID_SCHEMA, task: TASK_SCHEMA },
    required: ['kind', 'id', 'task'],
    status: '準備の記録を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { schedule, target, task, href, viewer } = await loadTask(ctx, input)
      if (task.doneAt) throw new ValidationError(`「${task.title}」は、もう済んでいます`)
      if (!canFinishTask(viewer, task)) throw new ValidationError('済みにできるのは、担当の人と管理者だけです')
      return {
        confirm: { title: '準備を済みにする', rows: [{ label: '予定', value: `${schedule.title}\n${dateLabel(schedule)}` }, { label: '準備', value: task.title }], warnings: [] },
        run: async () => {
          await finishScheduleTask(ctx.actor, target, task.id, true, ctx.now)
          return { result: { ok: true }, done: { label: `「${schedule.title}」の「${task.title}」を済みにしました`, href } }
        },
      }
    },
  },
]
