/** @jest-environment node */
import { isCronRequest } from '../cron'

describe('定時実行からの呼び出しの確認', () => {
  it('合い言葉が合うときだけ受け付ける', () => {
    expect(isCronRequest('Bearer secret-value', 'secret-value')).toBe(true)
    expect(isCronRequest('Bearer secret-valuX', 'secret-value')).toBe(false)
    expect(isCronRequest('secret-value', 'secret-value')).toBe(false)
    expect(isCronRequest(null, 'secret-value')).toBe(false)
  })

  it('合い言葉が未設定なら、何が送られてきても受け付けない', () => {
    expect(isCronRequest('Bearer undefined', undefined)).toBe(false)
    expect(isCronRequest('Bearer ', '')).toBe(false)
  })
})
