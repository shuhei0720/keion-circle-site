/** @jest-environment node */
import { sendFeeReminders } from '@/features/fees/reminders.service'
import { sendPollReminders } from '@/features/polls/reminders.service'
import { sendAttendanceReminders } from '@/features/schedule/reminders.service'
import { sendSongPollReminders } from '@/features/songs/reminders.service'
import { GET } from '../route'

jest.mock('@/features/schedule/reminders.service', () => ({ sendAttendanceReminders: jest.fn(async () => undefined) }))
jest.mock('@/features/polls/reminders.service', () => ({ sendPollReminders: jest.fn(async () => undefined) }))
jest.mock('@/features/fees/reminders.service', () => ({ sendFeeReminders: jest.fn(async () => undefined) }))
jest.mock('@/features/songs/reminders.service', () => ({ sendSongPollReminders: jest.fn(async () => undefined) }))

it('送ったかどうかを返さない。1つが失敗しても残りは送り、理由を書かずに 500 にする（Vercel の一覧に「失敗」と出る）', async () => {
  expect(await (await GET()).json()).toEqual({ ok: true })
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  jest.mocked(sendAttendanceReminders).mockRejectedValueOnce(new Error('database url'))
  const failed = await GET()
  expect(failed.status).toBe(500)
  expect(await failed.json()).toEqual({ error: '処理できませんでした' })
  expect(sendPollReminders).toHaveBeenCalledTimes(2)
  expect(sendSongPollReminders).toHaveBeenCalledTimes(2)
  expect(sendFeeReminders).toHaveBeenCalledTimes(2)
})
