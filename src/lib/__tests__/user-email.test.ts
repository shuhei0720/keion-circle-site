import { findUserIdByEmail, isUnverifiedByGoogle } from '../user-email'

const findUnique = jest.fn()
const findMany = jest.fn()
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...args: unknown[]) => findUnique(...args), findMany: (...args: unknown[]) => findMany(...args) } },
}))

beforeEach(() => {
  findUnique.mockReset().mockResolvedValue(null)
  findMany.mockReset().mockResolvedValue([])
})

describe('findUserIdByEmail', () => {
  it('データベースが別のアドレスの行を返しても、その人にしない（データベースの見比べだけを頼りにしない）', async () => {
    findMany.mockResolvedValue([{ id: 'other', email: 'taro@example.com' }])
    expect(await findUserIdByEmail('tar_@example.com')).toBeNull()
  })

  it('返ってきた行のうち、大文字・小文字だけが違うアドレスの、最初の人にする。アドレスの無い行は飛ばす', async () => {
    findMany.mockResolvedValue([{ id: 'other', email: 'taro@example.com' }, { id: 'none', email: null }, { id: 'first', email: 'Tar_@Example.com' }, { id: 'second', email: 'TAR_@example.com' }])
    expect(await findUserIdByEmail('tar_@example.com')).toBe('first')
  })

  it('% と _ と \\ は、ただの文字として探すように頼む', async () => {
    await findUserIdByEmail('a_b%c\\d@example.com')
    expect(findMany.mock.calls[0][0].where.email).toEqual({ equals: 'a\\_b\\%c\\\\d@example.com', mode: 'insensitive' })
  })

  it('先に登録した人から、10件まで頼む', async () => {
    await findUserIdByEmail('taro@example.com')
    expect(findMany.mock.calls[0][0]).toMatchObject({ orderBy: { createdAt: 'asc' }, take: 10 })
  })

  it('完全に一致する人がいれば、ほかは探さない', async () => {
    findUnique.mockResolvedValue({ id: 'exact' })
    expect(await findUserIdByEmail('taro@example.com')).toBe('exact')
    expect(findMany).not.toHaveBeenCalled()
  })

  it('長すぎるものと、制御文字が入ったものは、データベースに聞かない', async () => {
    for (const typed of ['taro@example.com\0', 'ta\nro@example.com', `${'a'.repeat(250)}@example.com`]) expect(await findUserIdByEmail(typed)).toBeNull()
    expect(findUnique).not.toHaveBeenCalled()
    expect(findMany).not.toHaveBeenCalled()
  })

  it('254文字までは探す。255文字からは探さない', async () => {
    findUnique.mockResolvedValue({ id: 'long' })
    expect(await findUserIdByEmail(`${'a'.repeat(242)}@example.com`)).toBe('long')
    expect(await findUserIdByEmail(`${'a'.repeat(243)}@example.com`)).toBeNull()
    expect(findUnique).toHaveBeenCalledTimes(1)
  })
})

describe('isUnverifiedByGoogle', () => {
  it('Google が「確かめていない」と答えたときだけ、止める（印が文字で届いても同じ）', () => {
    for (const profile of [{ email_verified: false }, { email_verified: 'false' }]) expect(isUnverifiedByGoogle(profile)).toBe(true)
    for (const profile of [{ email_verified: true }, { email_verified: 'true' }, {}, undefined, null]) expect(isUnverifiedByGoogle(profile)).toBe(false)
  })
})
