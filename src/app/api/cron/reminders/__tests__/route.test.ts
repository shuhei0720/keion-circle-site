/** @jest-environment node */
import { sendAttendanceReminders } from '@/features/schedule/reminders.service'
import { GET } from '../route'

jest.mock('@/features/schedule/reminders.service', () => ({ sendAttendanceReminders: jest.fn() }))

it('送ったかどうかを返さない。失敗したときは、理由を書かずに 500 にする（Vercel の一覧に「失敗」と出る）', async () => {
  expect(await (await GET()).json()).toEqual({ ok: true })
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  jest.mocked(sendAttendanceReminders).mockRejectedValueOnce(new Error('database url'))
  const failed = await GET()
  expect(failed.status).toBe(500)
  expect(await failed.json()).toEqual({ error: '処理できませんでした' })
})
