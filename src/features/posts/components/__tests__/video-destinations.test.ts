import { uploadToYouTube } from '@/features/youtube/upload/youtube-upload'
import { discardUnsavedMediaAction } from '@/features/posts/posts.actions'
import { VIDEO_DESTINATIONS } from '../video-destinations'

jest.mock('@/features/youtube/upload/youtube-upload', () => ({ uploadToYouTube: jest.fn() }))
jest.mock('@/features/posts/posts.actions', () => ({ discardUnsavedMediaAction: jest.fn(async () => undefined) }))

const file = new File(['movie'], '練習.mp4', { type: 'video/mp4' })
const SENT = { url: 'https://www.youtube.com/watch?v=abcdefghijk', bytes: 5 }

beforeEach(() => jest.clearAllMocks())

describe('YouTube へ送る', () => {
  it('送り終えた動画を返し、何も消さない', async () => {
    jest.mocked(uploadToYouTube).mockResolvedValue(SENT)
    await expect(VIDEO_DESTINATIONS.youtube.upload(file, { signal: new AbortController().signal, onProgress: () => {} })).resolves.toEqual(SENT)
    expect(discardUnsavedMediaAction).not.toHaveBeenCalled()
  })

  it('上げ終わったあとで中止していたら、付けずに、上げた動画を消す', async () => {
    const cancelled = new AbortController()
    jest.mocked(uploadToYouTube).mockImplementation(async () => {
      cancelled.abort()
      return SENT
    })
    await expect(VIDEO_DESTINATIONS.youtube.upload(file, { signal: cancelled.signal, onProgress: () => {} })).rejects.toThrow()
    expect(discardUnsavedMediaAction).toHaveBeenCalledWith([SENT.url])
  })
})
