/** @jest-environment node */
import { deleteImage, hasImage } from '../image-storage'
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

describe('saveImage', () => {
  const savedKeys = { service: process.env.SUPABASE_SERVICE_ROLE_KEY, anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY }
  const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  beforeEach(() => logged.mockClear())
  afterAll(() => {
    logged.mockRestore()
    const restore = (name: string, value: string | undefined) => (value === undefined ? delete process.env[name] : (process.env[name] = value))
    restore('SUPABASE_SERVICE_ROLE_KEY', savedKeys.service)
    restore('NEXT_PUBLIC_SUPABASE_ANON_KEY', savedKeys.anon)
  })

  /** 鍵の設定を変えて、1枚保存する（つなぐ部品は1度しか作られないので、毎回読み込み直す） */
  async function save(service: string, anon: string) {
    process.env.SUPABASE_SERVICE_ROLE_KEY = service
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anon
    jest.resetModules()
    const storage = await import('../image-storage')
    return storage.saveImage('avatars/1.jpg', new Uint8Array([1]), 'image/jpeg')
  }
  const sentKey = () => new Headers(fetchMock.mock.calls[0][1].headers).get('apikey')
  const accept = () => fetchMock.mockImplementation(async () => new Response('{"Key":"avatars/1.jpg"}', { status: 200, headers: { 'content-type': 'application/json' } }))

  it('鍵の前後に付いた改行を取る', async () => {
    accept()
    await expect(save('\nservice-key \n', 'anon-key')).resolves.toBe('https://images.example/storage/v1/object/public/avatars/avatars/1.jpg')
    expect(sentKey()).toBe('service-key')
  })

  it('伏せ字や改行の混ざった鍵は使わず、もう1つの鍵で保存する。記録に鍵の中身を出さない', async () => {
    for (const broken of ['sb_abcde•••••', 'sb_abcde\nPROD']) {
      fetchMock.mockReset()
      accept()
      await save(broken, 'anon-key')
      expect(sentKey()).toBe('anon-key')
    }
    const lines = logged.mock.calls.join('\n')
    expect(lines).toContain('SUPABASE_SERVICE_ROLE_KEY')
    expect(lines).not.toContain('sb_abcde')
  })

  it('使える鍵が無いときは、つながずに、そうと分かる文を返す', async () => {
    await expect(save('•••', '')).rejects.toThrow('保存先が設定されていません')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('保存先に断られたときだけ、番号を付けて知らせる。一時的な不調は、やり直せる失敗のままにする', async () => {
    // Supabase は、本当の番号を本文に入れて、HTTP は 400 で返すことが多い
    for (const [http, body, refused] of [[400, '403', '（403）'], [401, undefined, '（401）'], [400, '503', null], [400, '404', null], [429, '429', null], [500, '500', null]] as const) {
      fetchMock.mockReset()
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: body, message: 'x' }), { status: http, headers: { 'content-type': 'application/json' } }))
      const err = await save('service-key', '').catch((e: Error) => e)
      expect(err).toMatchObject(refused ? { name: 'AppError', message: expect.stringContaining(refused) } : { name: 'Error' })
    }
  })
})

describe('deleteImage', () => {
  it('何も消えなかったときだけ記録する（消す許可が無くても、エラーにならず空で返る）', async () => {
    const warned = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key'
    const reply = (rows: unknown[]) => fetchMock.mockImplementation(async () => new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } }))
    reply([{ name: 'event-reports/1766620800000-000000000001.jpg' }])
    await deleteImage(url())
    expect(warned).not.toHaveBeenCalled()
    reply([])
    await deleteImage(url())
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('imageStorage.nothingDeleted'))
    warned.mockRestore()
  })
})
