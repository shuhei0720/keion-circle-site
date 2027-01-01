import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { pollWriteTools } from '../poll-write.tools'

const now = new Date('2037-01-10T03:00:00.000Z')
const changeStatus = pollWriteTools.find(({ name }) => name === 'change_poll_status')!

afterAll(async () => {
  await cleanUpTestData()
  await prisma.$disconnect()
})

describe('change_poll_status', () => {
  // 確認を出している間の変化は、承認のときの見直し（prepare のやり直し）が断る。ここでは、そのあと実行までの間を見る
  it('再開は、中止したものだけを戻す。見直したあと、実行までの間に「決定・予定は削除」へ変わっていても、戻さない', async () => {
    const actor = await createTestUser('member')
    const poll = await prisma.poll.create({
      data: { title: 'AI再開の間', kind: 'activity', userId: actor.id, status: 'canceled', options: { create: [{ startsAt: new Date('2037-02-07T04:00:00Z') }] } },
      select: { id: true, options: { select: { id: true } } },
    })
    const { run } = await changeStatus.prepare({ actor, now, files: [], defer: () => {} }, { id: poll.id, action: 'reopen' })
    // 作った予定がもう無い「決定」。画面からは、作った人と管理者が受付中に戻せる状態
    const decided = { status: 'decided', decidedOptionId: poll.options[0].id, activityScheduleId: 'deleted-schedule' } as const
    await prisma.poll.update({ where: { id: poll.id }, data: decided })
    await expect(run()).rejects.toThrow('受付を再開できるのは')
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject(decided)
  })
})
