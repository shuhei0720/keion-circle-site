/** @jest-environment node */
import { ForbiddenError, NotFoundError, NotReadyError, ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { apiError } from '../api'

jest.mock('@/lib/session', () => ({ getCurrentUser: jest.fn() }))
jest.mock('@/lib/logging/logger', () => ({ log: { error: jest.fn(), warn: jest.fn(), info: jest.fn() } }))

const answer = async (err: unknown) => {
  const response = apiError('api.test', err)
  return { status: response.status, body: await response.json() }
}

describe('エラーを HTTP の応答にする', () => {
  beforeEach(() => jest.clearAllMocks())

  it('利用者に見せてよいエラーは、文をそのまま返す。記録には残さない', async () => {
    expect(await answer(new ValidationError('題名を入れてください'))).toEqual({ status: 400, body: { error: '題名を入れてください' } })
    expect((await answer(new ForbiddenError())).status).toBe(403)
    expect((await answer(new NotFoundError())).status).toBe(404)
    expect(log.error).not.toHaveBeenCalled()
  })

  it('少し待てば通る失敗は、やり直せる応答（503）にする', async () => {
    expect(await answer(new NotReadyError('まだ終わっていません'))).toEqual({ status: 503, body: { error: 'まだ終わっていません' } })
    expect(log.error).not.toHaveBeenCalled()
  })

  it('そのほかは、中身を返さずに記録する', async () => {
    const err = new Error('connection refused at 10.0.0.1')
    expect(await answer(err)).toEqual({ status: 500, body: { error: 'エラーが起きました。時間をおいてやり直してください。' } })
    expect(log.error).toHaveBeenCalledWith('api.test', err)
  })
})
