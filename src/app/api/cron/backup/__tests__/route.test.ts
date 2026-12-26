/** @jest-environment node */
import { runScheduledBackup } from '@/features/backup/backup.service'
import { keepYouTubeConnection } from '@/features/youtube/youtube-connection.service'
import { GET } from '../route'

jest.mock('@/features/backup/backup.service', () => ({ runScheduledBackup: jest.fn() }))
jest.mock('@/features/youtube/youtube-connection.service', () => ({ keepYouTubeConnection: jest.fn() }))

describe('毎日の処理', () => {
  const calls: string[] = []
  beforeEach(() => {
    calls.length = 0
    jest.mocked(runScheduledBackup).mockImplementation(async () => (calls.push('backup'), null))
    jest.mocked(keepYouTubeConnection).mockImplementation(async () => void calls.push('youtube'))
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => jest.restoreAllMocks())

  it('バックアップを先に済ませてから、YouTube の接続を確かめる', async () => {
    expect((await GET()).status).toBe(200)
    expect(calls).toEqual(['backup', 'youtube'])
  })

  it('片方が失敗しても、もう片方は動く', async () => {
    jest.mocked(runScheduledBackup).mockRejectedValueOnce(new Error('r2'))
    expect((await GET()).status).toBe(500)
    expect(calls).toEqual(['youtube'])
    jest.mocked(keepYouTubeConnection).mockRejectedValueOnce(new Error('google'))
    expect((await GET()).status).toBe(200)
  })
})
