import { hasImage } from '../image-storage'
import { imagePublicBase } from '../storage-urls'

const url = () => `${imagePublicBase()}/event-reports/1766620800000-000000000001.jpg`
const fetchMock = jest.fn()
const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const savedFetch = global.fetch

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://images.example'
  global.fetch = fetchMock
})
afterAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = savedUrl
  global.fetch = savedFetch
})
beforeEach(() => fetchMock.mockReset())

const answer = (status: number) => fetchMock.mockResolvedValue({ status, ok: status < 400 })

describe('hasImage', () => {
  it('保存先の答えで、あるかを決める。Supabase は、無い写真に 400 を返す', async () => {
    for (const [status, expected] of [[200, true], [400, false], [404, false]] as const) {
      answer(status)
      await expect(hasImage(url())).resolves.toBe(expected)
    }
    expect(fetchMock.mock.calls[0]).toEqual([expect.stringMatching(/\.jpg\?check=\d+$/), expect.objectContaining({ method: 'HEAD' })])
  })

  it('保存先の不調は、「無い」とは答えない', async () => {
    answer(503)
    await expect(hasImage(url())).rejects.toThrow('503')
  })

  it('自分の保存先でない URL には、つながない', async () => {
    await expect(hasImage('https://evil.example/1.jpg')).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
