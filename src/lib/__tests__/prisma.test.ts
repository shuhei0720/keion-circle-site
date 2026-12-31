import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const mockConnect = jest.fn()
const mockClient = jest.fn(() => ({ $connect: mockConnect }))
jest.mock('@prisma/client', () => ({ PrismaClient: mockClient }))

// Vercel は、関数を起動だけして止めることがある。つなぐ途中で止まると、相手が時間切れで切り、
// 動き出したあとの最初の問い合わせが失敗する（.claude/plans/078-no-eager-db-connect.md）
describe('データベースにつなぐ部品', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    jest.clearAllMocks()
    // 本番でないときは、作った部品を globalThis に置いて使い回す
    delete (globalThis as { prisma?: unknown }).prisma
  })

  it.each(['production', 'development', 'test'])('NODE_ENV が %s でも、読み込んだだけではつなぎに行かない', (value) => {
    jest.replaceProperty(process, 'env', { ...process.env, NODE_ENV: value } as NodeJS.ProcessEnv)
    jest.isolateModules(() => {
      // jest.setup.js が '@/lib/prisma' を空の代役にしている。本物を読み込む
      jest.requireActual('../prisma')
    })
    // 本物が読み込まれた（1つも作られていないのに通る、を防ぐ）
    expect(mockClient).toHaveBeenCalledTimes(1)
    expect(mockConnect).not.toHaveBeenCalled()
  })

  it('src のどこにも、自分からつなぎに行く所が無い', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'src'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0')
    // 消しただけで、まだ git に知らせていないファイルは、読まない
    const sources = files.filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__/') && existsSync(file))
    // 1つも見つからないのは、調べ方のほうが壊れている
    expect(sources).toContain('src/lib/prisma.ts')
    expect(sources.filter((file) => readFileSync(file, 'utf8').includes('$connect('))).toEqual([])
  })
})
