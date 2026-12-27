import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { addScheduleTasks, assignScheduleTasks, finishScheduleTask, listOpenTasks, listScheduleTasks, notifyTasksAssigned, removeScheduleTask } from '../tasks.service'
import { createTasks } from '../tasks.repository'
import type { ScheduleTarget } from '../tasks.types'

// メールの送信だけを代役にする
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ batch: { send } })) }))
process.env.RESEND_API_KEY = 're_integration_mocked'

type Mail = { to: string; subject: string; text: string }
type TestUser = Awaited<ReturnType<typeof createTestUser>>
const NOW = new Date('2037-08-01T03:00:00.000Z')

let admin: TestUser
let member: TestUser
let other: TestUser
beforeAll(async () => {
  admin = await createTestUser('admin', { emailNotifications: true })
  member = await createTestUser('member', { emailNotifications: true })
  other = await createTestUser('member', { emailNotifications: true })
})
beforeEach(() => send.mockReset().mockResolvedValue({ data: [], error: null }))
afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

const DATE = new Date('2037-08-10T19:00:00.000Z')
async function newTarget(kind: 'activity' | 'event' = 'activity', text = 'スタジオの予約\n写真の撮影', date: Date | null = DATE): Promise<ScheduleTarget> {
  const data = { title: '準備の試し', date, userId: admin.id }
  const { id } = kind === 'activity' ? await prisma.activitySchedule.create({ data }) : await prisma.event.create({ data })
  await addScheduleTasks(admin, { kind, id }, text)
  return { kind, id }
}
const idOf = async (target: ScheduleTarget, title: string) => (await listScheduleTasks(member, target)).find((task) => task.title === title)!.id
const assign = async (actor: TestUser, target: ScheduleTarget, title: string, from: TestUser | null, to: TestUser | null) =>
  assignScheduleTasks(actor, target, [{ taskId: await idOf(target, title), from: from?.id ?? null, to: to?.id ?? null }])
const rows = async (target: ScheduleTarget) => (await listScheduleTasks(member, target)).map((task) => [task.title, task.assignee?.id ?? null, Boolean(task.doneAt)])

describe.each(['activity', 'event'] as const)('準備と担当（%s）', (kind) => {
  it('足した順に並ぶ。同じ名前は増えない。担当の人が済みにして、取り消せる', async () => {
    const target = await newTarget(kind)
    expect(await addScheduleTasks(admin, target, '写真の撮影\n片付け')).toEqual(['片付け'])
    await assign(member, target, '写真の撮影', null, member)
    const id = await idOf(target, '写真の撮影')
    await finishScheduleTask(member, target, id, true, NOW)
    // もう一度押しても、済んだ時刻は変わらない
    await finishScheduleTask(admin, target, id, true, new Date(NOW.getTime() + 60_000))
    expect(await rows(target)).toEqual([['スタジオの予約', null, false], ['写真の撮影', member.id, true], ['片付け', null, false]])
    expect((await prisma.scheduleTask.findUniqueOrThrow({ where: { id } })).doneAt).toEqual(NOW)
    await finishScheduleTask(member, target, id, false, NOW)
    await assign(member, target, '写真の撮影', member, null)
    expect((await rows(target))[1]).toEqual(['写真の撮影', null, false])
  })

  it('予定を消すと、準備も消える。ほかの予定の準備は、この予定から触れない', async () => {
    const target = await newTarget(kind)
    const another = await newTarget(kind)
    const id = await idOf(another, '写真の撮影')
    await expect(removeScheduleTask(admin, target, id)).rejects.toThrow(NotFoundError)
    await expect(finishScheduleTask(admin, target, id, true, NOW)).rejects.toThrow(NotFoundError)
    await (kind === 'activity' ? prisma.activitySchedule.delete({ where: { id: target.id } }) : prisma.event.delete({ where: { id: target.id } }))
    expect(await listScheduleTasks(member, target)).toEqual([])
    expect(await listScheduleTasks(member, another)).toHaveLength(2)
  })
})

describe('だれができるか', () => {
  it('メンバーは、足す・消す・ほかの人を担当にする・ほかの人の分を済みにする、ができない', async () => {
    const target = await newTarget()
    const id = await idOf(target, '写真の撮影')
    await expect(addScheduleTasks(member, target, '片付け')).rejects.toThrow(ForbiddenError)
    await expect(removeScheduleTask(member, target, id)).rejects.toThrow(ForbiddenError)
    await expect(assign(member, target, '写真の撮影', null, other)).rejects.toThrow(ForbiddenError)
    await expect(finishScheduleTask(member, target, id, true, NOW)).rejects.toThrow(ForbiddenError)
    await assign(admin, target, '写真の撮影', null, other)
    await expect(finishScheduleTask(member, target, id, true, NOW)).rejects.toThrow(ForbiddenError)
    // 「空いている」と言って、ほかの人の担当を取ることもできない
    await expect(assign(member, target, '写真の撮影', null, member)).rejects.toThrow('ほかの人が先に変更した準備があります')
    expect(await rows(target)).toEqual([['スタジオの予約', null, false], ['写真の撮影', other.id, false]])
  })

  it('無い予定には足せない。いないメンバーは担当にできない', async () => {
    await expect(addScheduleTasks(admin, { kind: 'activity', id: 'none' }, '片付け')).rejects.toThrow(NotFoundError)
    const target = await newTarget()
    await expect(assignScheduleTasks(admin, target, [{ taskId: await idOf(target, '写真の撮影'), from: null, to: 'none' }])).rejects.toThrow(NotFoundError)
  })
})

// ボタンに埋め込んだ値は、送る人が書き換えられる。文字でない ID を、データベースの検索の条件として読ませない
it.each([['条件', { not: '' }], ['無し', undefined], ['空', '']])('ID が文字でない・空の要求（%s）は断り、1件も変わらない', async (_label, forged) => {
  const target = await newTarget()
  const taskId = await idOf(target, '写真の撮影')
  const id = forged as string
  const another = await newTarget('event')
  for (const [to, task] of [[{ ...target, id }, id], [target, id], [{ ...target, id }, taskId], [{ kind: 'xxx' as 'event', id: target.id }, taskId]] as const) {
    await expect(removeScheduleTask(admin, to, task)).rejects.toThrow(NotFoundError)
    await expect(finishScheduleTask(admin, to, task, true, NOW)).rejects.toThrow(NotFoundError)
    await expect(assignScheduleTasks(admin, to, [{ taskId: task, from: null, to: member.id }])).rejects.toThrow(NotFoundError)
  }
  await expect(addScheduleTasks(admin, { ...target, id }, '片付け')).rejects.toThrow(NotFoundError)
  for (const kept of [target, another]) expect(await rows(kept)).toEqual([['スタジオの予約', null, false], ['写真の撮影', null, false]])
})

it('同じ準備を2回並べた要求は断る', async () => {
  const target = await newTarget()
  const taskId = await idOf(target, '写真の撮影')
  await expect(assignScheduleTasks(admin, target, [{ taskId, from: null, to: member.id }, { taskId, from: null, to: other.id }])).rejects.toThrow(ValidationError)
  expect(await rows(target)).toEqual([['スタジオの予約', null, false], ['写真の撮影', null, false]])
})

describe('同時に変えたとき', () => {
  it('2人が同時に入っても、担当になるのは1人', async () => {
    const target = await newTarget()
    const results = await Promise.allSettled([assign(member, target, '写真の撮影', null, member), assign(other, target, '写真の撮影', null, other)])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('開いたあとに1つでも変わっていたら、まとめて決めた担当は1つも保存しない', async () => {
    const target = await newTarget()
    const [first, second] = await Promise.all([idOf(target, 'スタジオの予約'), idOf(target, '写真の撮影')])
    await assign(member, target, '写真の撮影', null, member)
    const changes = [{ taskId: first, from: null, to: other.id }, { taskId: second, from: null, to: other.id }]
    await expect(assignScheduleTasks(admin, target, changes)).rejects.toThrow(ValidationError)
    expect(await rows(target)).toEqual([['スタジオの予約', null, false], ['写真の撮影', member.id, false]])
    // 済んだ準備の担当も変えられない
    await finishScheduleTask(member, target, second, true, NOW)
    await expect(assign(admin, target, '写真の撮影', member, other)).rejects.toThrow(ValidationError)
  })
})

it('返事が届かずに押し直しても、断らない。もう決まっている人には、もう一度知らせない', async () => {
  const target = await newTarget()
  const [first, second] = await Promise.all([idOf(target, 'スタジオの予約'), idOf(target, '写真の撮影')])
  const change = { taskId: first, from: null, to: member.id }
  expect(await assignScheduleTasks(admin, target, [change])).toHaveLength(1)
  expect(await assignScheduleTasks(admin, target, [change])).toEqual([])
  expect(await assignScheduleTasks(admin, target, [change, { taskId: second, from: null, to: other.id }])).toEqual([{ userId: other.id, titles: ['写真の撮影'] }])
  expect(await rows(target)).toEqual([['スタジオの予約', member.id, false], ['写真の撮影', other.id, false]])
})

it('同時に同じ準備を足しても、1つのまま', async () => {
  const target = await newTarget('activity', '写真の撮影')
  await createTasks(target, ['写真の撮影', '片付け'])
  expect(await rows(target)).toEqual([['写真の撮影', null, false], ['片付け', null, false]])
})

it.each([['終わった予定', new Date('2020-01-10T19:00:00.000Z')], ['日時未定の予定', null]])('%sでも、足して、担当を決めて、済みにできる', async (_label, date) => {
  const target = await newTarget('activity', '写真の撮影', date)
  await assign(admin, target, '写真の撮影', null, member)
  await finishScheduleTask(member, target, await idOf(target, '写真の撮影'), true, NOW)
  expect(await rows(target)).toEqual([['写真の撮影', member.id, true]])
})

it('担当になった人だけに、その人の準備が書かれたメールが1通届く。自分で決めた本人には届かない', async () => {
  const target = await newTarget('activity', '予約\n写真\n報告\n片付け')
  const ids = await Promise.all(['予約', '写真', '報告'].map((title) => idOf(target, title)))
  const assigned = await assignScheduleTasks(admin, target, [
    { taskId: ids[0], from: null, to: member.id },
    { taskId: ids[1], from: null, to: member.id },
    { taskId: ids[2], from: null, to: admin.id },
  ])
  await notifyTasksAssigned(admin.id, target, assigned)
  const mails = send.mock.calls.flatMap(([batch]) => batch as Mail[])
  expect(mails.map((mail) => mail.to)).toEqual([member.email])
  expect(mails[0].subject).toBe('【BOLD軽音】準備の担当「準備の試し」')
  expect(mails[0].text).toContain('準備の担当になりました。\n・予約\n・写真\n')
  expect(mails[0].text).not.toContain('報告')
  expect(mails[0].text).toContain(`/activity-schedules/${target.id}`)
})

it('ホームのもとになる一覧は、残っている自分の分。管理者には、担当のいない分も入る。メンバーを消すと、担当は空に戻る', async () => {
  const target = await newTarget('event')
  const leaving = await createTestUser('member')
  await assign(admin, target, '写真の撮影', null, leaving)
  const open = async (viewer: TestUser) => (await listOpenTasks(viewer)).filter((task) => task.schedule.id === target.id).map((task) => [task.title, task.assigneeId, task.schedule.kind])
  expect(await open(leaving)).toEqual([['写真の撮影', leaving.id, 'event']])
  expect(await open(other)).toEqual([])
  expect(await open(admin)).toEqual([['スタジオの予約', null, 'event']])
  await prisma.user.delete({ where: { id: leaving.id } })
  expect(await open(admin)).toEqual([['スタジオの予約', null, 'event'], ['写真の撮影', null, 'event']])
  await finishScheduleTask(admin, target, await idOf(target, '写真の撮影'), true, NOW)
  expect(await open(admin)).toEqual([['スタジオの予約', null, 'event']])
})
