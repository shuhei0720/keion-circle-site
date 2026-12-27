import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { sendNotice } from '@/lib/notifications'
import { parsePushDevice, savePushDevice } from '@/lib/push'
import { setPassword } from '@/features/auth/auth.repository'
import { cleanUpTestData, createTestUser, prisma } from '@/test-support/integration'
import { createTestDevice } from '@/test-support/push-device'
import { listNotificationRecipients } from '../members.service'
import { addPushDevice, getPushSettings, stopPushDevice } from '../push.service'

const NOW = new Date('2037-05-01T03:00:00.000Z')
const NOTICE = { subject: '【BOLD軽音】新しい予定「練習」', lines: ['予定が登録されました。'], linkLabel: '予定を見る', path: '/schedule/activity/1' }

// 通知の配信元の代役。端末ごとに、届いた中身と、次に返す番号を持つ
let server: Server
const received = new Map<string, Buffer[]>()
const replies = new Map<string, number>()
let base = ''
let count = 0
/** 端末を1台作る。status は、配信元が返す番号 */
function device(status = 201) {
  const path = `/push/device-${++count}`
  replies.set(path, status)
  const { subscription, open } = createTestDevice(base + path.replace('/push', ''))
  return { subscription, inbox: () => (received.get(path) ?? []).map(open), reply: (next: number) => replies.set(path, next) }
}

beforeAll(async () => {
  server = createServer((req, res) => {
    // 0 は、返事をしない配信元
    if (replies.get(req.url!) === 0) return
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const status = replies.get(req.url!) ?? 404
      if (status === 201) received.set(req.url!, [...(received.get(req.url!) ?? []), Buffer.concat(chunks)])
      res.writeHead(status).end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://localhost:${(server.address() as AddressInfo).port}/push`
  process.env.PUSH_DEV_ENDPOINT = base
  process.env.AUTH_SECRET ||= 'secret-for-push-test'
})
afterAll(async () => {
  delete process.env.PUSH_DEV_ENDPOINT
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await cleanUpTestData()
  await prisma.$disconnect()
})
const endpoints = async (actor: Parameters<typeof getPushSettings>[0]) => (await getPushSettings(actor)).endpoints
/** お知らせを送る（結合テストのほかの利用者には送らない） */
async function notify(...ids: string[]) {
  return sendNotice((await listNotificationRecipients()).filter(({ id }) => ids.includes(id)), NOTICE)
}

it('オンにすると、その場で1通届く。止めると届かない', async () => {
  const member = await createTestUser('member')
  const phone = device()
  await addPushDevice(member, phone.subscription, NOW)
  expect(phone.inbox()).toEqual([{ title: '通知をオンにしました', body: expect.any(String), path: '/profile' }])
  expect(await endpoints(member)).toEqual([phone.subscription.endpoint])

  expect(await notify(member.id)).toEqual({ sent: 1, failed: [] })
  expect(phone.inbox()[1]).toEqual({ title: '新しい予定「練習」', body: '予定が登録されました。', path: '/schedule/activity/1' })

  await stopPushDevice(member, phone.subscription.endpoint)
  expect(await notify(member.id)).toEqual({ sent: 0, failed: [] })
  expect(phone.inbox()).toHaveLength(2)
})

it('お知らせメールを止めている人は、通知を入れたときだけ宛先に入り、メールの宛先は空になる', async () => {
  const [muted, silent, mailed] = [await createTestUser('member'), await createTestUser('member'), await createTestUser('member', { emailNotifications: true })]
  for (const actor of [muted, mailed]) await addPushDevice(actor, device().subscription, NOW)
  const recipients = new Map((await listNotificationRecipients()).map(({ id, email }) => [id, email]))
  expect(recipients.get(muted.id)).toBeNull()
  expect(recipients.has(silent.id)).toBe(false)
  expect(recipients.get(mailed.id)).toBe(mailed.email)
})

it('届けられない端末は、覚えない', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const member = await createTestUser('member')
  for (const status of [410, 500]) await expect(addPushDevice(member, device(status).subscription, NOW)).rejects.toThrow('通知を送れませんでした')
  await expect(addPushDevice(member, { endpoint: 'https://example.com/push' }, NOW)).rejects.toThrow('このブラウザの通知には送れません')
  expect(await endpoints(member)).toEqual([])
})

it('何台でも届く。使えなくなった端末は消し、一時の失敗では消さない', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const member = await createTestUser('member')
  const [phone, old, busy] = [device(), device(), device()]
  for (const { subscription } of [phone, old, busy]) await addPushDevice(member, subscription, NOW)
  old.reply(410)
  busy.reply(503)
  expect(await notify(member.id)).toEqual({ sent: 1, failed: [] })
  expect(phone.inbox()).toHaveLength(2)
  expect((await endpoints(member)).sort()).toEqual([phone.subscription.endpoint, busy.subscription.endpoint].sort())
  // 送り先の URL は、知っている人が通知を送るのに使えるので、記録に残さない
  expect(error.mock.calls.flat().join('\n')).not.toContain('/device-')

  phone.reply(503)
  expect(await notify(member.id)).toEqual({ sent: 0, failed: [member.id] })
})

it('配信元ではない URL が保存されていても、そこへは送らない', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const member = await createTestUser('member')
  const phone = device()
  await addPushDevice(member, phone.subscription, NOW)
  // 代役の決まった場所の外。送ってしまうと、届いた記録が残る
  const outside = phone.subscription.endpoint.replace('/push/', '/other/')
  await prisma.pushDevice.updateMany({ where: { userId: member.id }, data: { endpoint: outside } })
  const requested = jest.spyOn(globalThis, 'fetch')
  expect(await notify(member.id)).toEqual({ sent: 0, failed: [member.id] })
  expect(requested).not.toHaveBeenCalled()
  requested.mockRestore()
})

it('同じ端末をほかの人が使い始めたら、その人にだけ届く。ほかの人の端末は止められない', async () => {
  const [first, second] = [await createTestUser('member'), await createTestUser('member')]
  const shared = device()
  await addPushDevice(first, shared.subscription, NOW)
  await addPushDevice(second, shared.subscription, NOW)
  expect([await endpoints(first), await endpoints(second)]).toEqual([[], [shared.subscription.endpoint]])
  await stopPushDevice(first, shared.subscription.endpoint)
  expect(await endpoints(second)).toHaveLength(1)
  // 送り先の URL を知っているだけでは、取れない
  const guessed = { ...createTestDevice(shared.subscription.endpoint).subscription }
  await expect(addPushDevice(first, guessed, NOW)).rejects.toThrow('このブラウザの通知には送れません')
  expect(await endpoints(second)).toHaveLength(1)
})

it('確認用のサイトでは、通知を入れられず、本物の端末へも送らない', async () => {
  const member = await createTestUser('member')
  const phone = device()
  await addPushDevice(member, phone.subscription, NOW)
  process.env.VERCEL_ENV = 'preview'
  try {
    await expect(addPushDevice(member, device().subscription, NOW)).rejects.toThrow('確認用のサイトでは')
    expect(await notify(member.id)).toEqual({ sent: 0, failed: [] })
  } finally {
    delete process.env.VERCEL_ENV
  }
  expect(phone.inbox()).toHaveLength(1)
})

it('端末の一覧を読めなくても例外にせず、送れなかった人に数える', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const member = await createTestUser('member')
  jest.spyOn(prisma.pushDevice, 'findMany').mockRejectedValueOnce(new Error('down'))
  expect(await sendNotice([{ id: member.id, email: null, name: null }], NOTICE)).toEqual({ sent: 0, failed: [member.id] })
})

it('1人10台まで。超えたら古いものから消す', async () => {
  const member = await createTestUser('member')
  const devices = Array.from({ length: 11 }, () => device())
  for (const { subscription } of devices) await addPushDevice(member, subscription, NOW)
  const left = await endpoints(member)
  expect(left).toHaveLength(10)
  expect(left).not.toContain(devices[0].subscription.endpoint)
  // 届けられなかった端末のために、使えている端末を消さない
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  await expect(addPushDevice(member, device(500).subscription, NOW)).rejects.toThrow('通知を送れませんでした')
  expect((await endpoints(member)).sort()).toEqual(left.sort())
})

it('返事をしない端末があっても、ほかの全部の端末に届く', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const members = [await createTestUser('member'), await createTestUser('member'), await createTestUser('member')]
  const [first, last] = [await createTestUser('member'), await createTestUser('member')]
  const devices = members.flatMap((member) => Array.from({ length: 8 }, () => ({ member, phone: device() })))
  // 送る順番がどちら向きでも見つけられるように、返事をしない端末を、最初と最後に1台ずつ入れる
  await savePushDevice(first.id, parsePushDevice(device(0).subscription))
  for (const { member, phone } of devices) await savePushDevice(member.id, parsePushDevice(phone.subscription))
  await savePushDevice(last.id, parsePushDevice(device(0).subscription))
  const result = await notify(first.id, last.id, ...members.map(({ id }) => id))
  expect({ ...result, failed: result.failed.sort() }).toEqual({ sent: 3, failed: [first.id, last.id].sort() })
  for (const { phone } of devices) expect(phone.inbox()).toHaveLength(1)
}, 20_000)

it('オンにするのは、1日20回まで', async () => {
  const member = await createTestUser('member')
  const phone = device()
  for (let i = 0; i < 20; i++) await addPushDevice(member, phone.subscription, NOW)
  await expect(addPushDevice(member, phone.subscription, NOW)).rejects.toThrow('明日やり直してください')
})

it('パスワードを変えると、その人の全部の端末で止まる', async () => {
  const [member, other] = [await createTestUser('member'), await createTestUser('member')]
  for (const actor of [member, member, other]) await addPushDevice(actor, device().subscription, NOW)
  await setPassword(member.id, 'hash', NOW)
  expect(await endpoints(member)).toEqual([])
  expect(await endpoints(other)).toHaveLength(1)
})
