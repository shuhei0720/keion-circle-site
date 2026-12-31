import { SITE_TAG, cleanTitle, connectMessage, detachNote, fileProblem, formatDuration, isLimitReason, isLongVideo, isSettling, isSiteUpload, isUploadUrl, isVideoId, longVideoProblem, moveStage, parseDuration, refusalMessage, removalNote, siteVideoCondition, uploadType, uploadedVideoState, videoCondition, videoTitle } from '../youtube.logic'

const GB = 1024 ** 3

describe('題名', () => {
  it('使えない記号を除き、空なら決まった題名にする', () => {
    expect(cleanTitle('  <定例ライブ>\n 12月  ')).toBe('定例ライブ 12月')
    expect(cleanTitle('<>')).toBe('活動報告の動画')
  })

  it('100文字までに収め、絵文字の途中で切らない', () => {
    expect(cleanTitle('あ'.repeat(101))).toBe('あ'.repeat(100))
    expect(cleanTitle('あ'.repeat(99) + '🎸')).toBe('あ'.repeat(99))
    expect(cleanTitle('あ'.repeat(98) + '🎸')).toBe('あ'.repeat(98) + '🎸')
  })

  it('2本以上あるときだけ番号を付け、番号も100文字に入れる', () => {
    expect(videoTitle('12月ライブ', 0, 1)).toBe('12月ライブ')
    expect(videoTitle('12月ライブ', 1, 3)).toBe('12月ライブ 2')
    expect(videoTitle('あ'.repeat(120), 9, 12)).toBe('あ'.repeat(97) + ' 10')
  })
})

describe('送るファイル', () => {
  it('256GB までを送れる', () => {
    expect(fileProblem(1)).toBeNull()
    expect(fileProblem(256 * GB)).toBeNull()
    expect(fileProblem(256 * GB + 1)).toContain('256GB')
    expect(fileProblem(0)).toContain('空')
  })

  it.each([undefined, '100', -1, 1.5, NaN])('大きさとして正しくない %p は断る', (size) => {
    expect(fileProblem(size)).toBe('動画の情報が正しくありません')
  })

  it('15分を超えたら長い動画。長さが分からなければ、そうみなさない', () => {
    expect([900, 900.1, 3600].map(isLongVideo)).toEqual([false, true, true])
    expect([null, undefined, '3600', NaN].map(isLongVideo)).toEqual([false, false, false, false])
  })

  it('長い動画を上げられない理由は、確認すれば上げられるかどうかで変わる', () => {
    expect(longVideoProblem('allowed')).toBeNull()
    expect(longVideoProblem('eligible')).toContain('電話番号')
    expect(longVideoProblem('disallowed')).not.toContain('電話番号')
  })

  it('動画の種類だけをそのまま伝える', () => {
    expect(uploadType('video/quicktime')).toBe('video/quicktime')
    expect(uploadType('')).toBe('application/octet-stream')
    expect(uploadType('text/html')).toBe('application/octet-stream')
    expect(uploadType('video/mp4\r\nX-Evil: 1')).toBe('application/octet-stream')
  })
})

describe('送り先の URL', () => {
  const endpoints = ['https://www.googleapis.com/upload/youtube/v3/videos']

  it('YouTube の受け口だけを認める', () => {
    expect(isUploadUrl('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc', endpoints)).toBe(true)
  })

  it.each([
    'https://www.googleapis.com/upload/youtube/v3/videos',
    'https://www.googleapis.com/upload/youtube/v3/videos/../../drive?upload_id=a',
    'https://www.googleapis.com.example.com/upload/youtube/v3/videos?upload_id=a',
    'https://user:pass@www.googleapis.com/upload/youtube/v3/videos?upload_id=a',
    'http://www.googleapis.com/upload/youtube/v3/videos?upload_id=a',
    'http://169.254.169.254/?upload_id=a',
    'upload_id=a',
    null,
  ])('%p は認めない', (url) => {
    expect(isUploadUrl(url, endpoints)).toBe(false)
  })

  it('動画の ID の形を確かめる', () => {
    expect(isVideoId('dQw4w9WgXcQ')).toBe(true)
    expect(isVideoId('a/../b12345')).toBe(false)
    expect(isVideoId(12345678)).toBe(false)
  })
})

describe('長さ', () => {
  it.each([
    ['PT1H2M3S', 3723, '1:02:03'],
    ['PT45S', 45, '0:45'],
    ['PT15M', 900, '15:00'],
    ['P1DT1S', 86401, '24:00:01'],
  ])('%s', (value, seconds, text) => {
    expect(parseDuration(value)).toBe(seconds)
    expect(formatDuration(seconds)).toBe(text)
  })

  it('処理中（0秒）や読めない値は、不明にする', () => {
    expect(parseDuration('P0D')).toBeNull()
    expect(parseDuration('')).toBeNull()
  })
})

describe('YouTube での状態', () => {
  const base = { uploadStatus: 'processed', privacy: 'unlisted', reason: null, blockedIn: [], allowedIn: null, duration: 'PT1M' }

  it('再生できる・処理中・無い', () => {
    expect(videoCondition(base)).toEqual({ state: 'ready' })
    expect(videoCondition({ ...base, uploadStatus: 'uploaded' })).toEqual({ state: 'processing' })
    expect(videoCondition({ ...base, uploadStatus: 'deleted' })).toEqual({ state: 'missing' })
    expect(videoCondition(undefined)).toEqual({ state: 'missing' })
  })

  it('「処理が終わった」と分かるまでは、再生できる扱いにしない。非公開の動画も同じ', () => {
    expect(videoCondition({ ...base, uploadStatus: '' })).toEqual({ state: 'processing' })
    expect(videoCondition({ ...base, privacy: 'private' })).toMatchObject({ state: 'blocked', reason: expect.stringContaining('非公開') })
    expect(videoCondition({ ...base, privacy: 'public' })).toEqual({ state: 'ready' })
  })

  it('権利や長さで止められたときは、理由を出す', () => {
    expect(videoCondition({ ...base, uploadStatus: 'rejected', reason: 'length' })).toMatchObject({ state: 'blocked', reason: expect.stringContaining('15分') })
    expect(videoCondition({ ...base, uploadStatus: 'rejected', reason: 'claim' })).toMatchObject({ state: 'blocked', reason: expect.stringContaining('音楽') })
    expect(videoCondition({ ...base, uploadStatus: 'rejected', reason: 'new-reason' })).toMatchObject({ state: 'blocked' })
    expect(videoCondition({ ...base, uploadStatus: 'failed' })).toMatchObject({ state: 'failed' })
  })

  it('日本で見られるかどうかだけを見る', () => {
    expect(videoCondition({ ...base, blockedIn: ['US', 'JP'] })).toMatchObject({ state: 'blocked' })
    expect(videoCondition({ ...base, allowedIn: ['US'] })).toMatchObject({ state: 'blocked' })
    expect(videoCondition({ ...base, blockedIn: ['US'] })).toEqual({ state: 'ready' })
    expect(videoCondition({ ...base, allowedIn: ['JP'] })).toEqual({ state: 'ready' })
  })
})

describe('画面に出す文', () => {
  it('つなぐ操作の結果は、知っている値だけを出す', () => {
    expect(connectMessage('connected')).toMatchObject({ ok: true })
    expect(connectMessage('scope')).toMatchObject({ ok: false, text: expect.stringContaining('チェック') })
    expect(connectMessage('toString')).toBeNull()
    expect(connectMessage(['connected'])).toBeNull()
  })

  it('待てばまた使える断られ方（上限）を、ほかと見分ける', () => {
    for (const reason of ['quotaExceeded', 'dailyLimitExceeded', 'uploadLimitExceeded', 'uploadRateLimitExceeded']) expect(isLimitReason(reason)).toBe(true)
    for (const reason of ['forbidden', 'videoNotFound', 'accessNotConfigured', '']) expect(isLimitReason(reason)).toBe(false)
  })

  it('断られた理由のうち、直し方の分かるものだけを出す', () => {
    expect(refusalMessage(403, 'quotaExceeded')).toContain('上限')
    expect(refusalMessage(429, 'uploadRateLimitExceeded')).toContain('上限')
    expect(refusalMessage(403, 'insufficientPermissions')).toContain('つなぎ直して')
    expect(refusalMessage(401, '')).toContain('切れて')
    expect(refusalMessage(503, 'backendError')).toBeNull()
    // 短い時間の使いすぎは、待てば直る（「明日」とは言わない）
    expect(refusalMessage(403, 'rateLimitExceeded')).toBeNull()
  })

  it('つながっているときだけ、YouTube からも消えると伝える', () => {
    expect(removalNote('ready')).toContain('消えます')
    expect(removalNote('none')).toContain('残ります')
    expect(removalNote('expired')).toContain('残ります')
  })

  it('動画を外す前の注意では、いつも「元に戻せません」と伝える。YouTube の分が残るときだけ書き足す', () => {
    const erased = '外して保存すると、動画も消えます。元に戻せません。'
    expect(detachNote('ready', true)).toBe(erased)
    expect(detachNote('none', false)).toBe(erased)
    expect(detachNote('expired', true)).toBe(`${erased}YouTube とつながっていない間は、YouTube の動画は残ります。`)
  })
})

describe('送り終えた動画を記録してよいか', () => {
  const CHANNEL = 'UCown'
  const now = new Date('2026-12-31T09:20:00Z')
  const DAY = 24 * 60
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
  const video = (over: { channelId?: string; tags?: string[]; publishedAt?: string | null } = {}) => ({ channelId: CHANNEL, tags: [SITE_TAG], publishedAt: ago(0), ...over })

  it('つないだチャンネルにあって、目印のタグが付いていれば、このサイトの動画', () => {
    expect(isSiteUpload(video(), CHANNEL)).toBe(true)
    expect(isSiteUpload(video({ tags: ['ほかのタグ'] }), CHANNEL)).toBe(false)
    expect(isSiteUpload(video({ channelId: 'UCother' }), CHANNEL)).toBe(false)
    expect(uploadedVideoState(video({ publishedAt: ago(2 * DAY) }), CHANNEL, now)).toBe('ours')
  })

  it('上げた直後で、タグがまだ付いていない形のものは、決めつけずに待つ', () => {
    expect(uploadedVideoState(video({ tags: [] }), CHANNEL, now)).toBe('wait')
    // 長い動画は、送りはじめから終わりまでに時間がかかる
    expect(uploadedVideoState(video({ tags: [], publishedAt: ago(DAY - 1) }), CHANNEL, now)).toBe('wait')
    // チャンネルや日時が、まだ入っていない形
    expect(uploadedVideoState({ channelId: '', tags: [], publishedAt: null }, CHANNEL, now)).toBe('wait')
    expect(uploadedVideoState(video({ tags: [], publishedAt: 'いつか' }), CHANNEL, now)).toBe('wait')
    // 時計のずれで、少し先の日時になっているとき
    expect(uploadedVideoState(video({ tags: [], publishedAt: ago(-5) }), CHANNEL, now)).toBe('wait')
    // タグがあっても、チャンネルが分かるまでは記録しない
    expect(uploadedVideoState(video({ channelId: '' }), CHANNEL, now)).toBe('wait')
  })

  it('1日たってもタグが無いもの、別のチャンネルのものは、このサイトの動画ではない', () => {
    expect(uploadedVideoState(video({ tags: [], publishedAt: ago(DAY) }), CHANNEL, now)).toBe('foreign')
    expect(uploadedVideoState(video({ channelId: '', publishedAt: ago(DAY) }), CHANNEL, now)).toBe('foreign')
    expect(uploadedVideoState(video({ channelId: 'UCother', tags: [] }), CHANNEL, now)).toBe('foreign')
    // 別のチャンネルなら、目印のタグがあっても待たない
    expect(uploadedVideoState(video({ channelId: 'UCother' }), CHANNEL, now)).toBe('foreign')
  })
})

describe('移した動画を待つか', () => {
  const now = new Date('2026-12-26T03:00:00Z')
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000)

  it('処理中と、状態が分からない間は待つ。再生できる・止められたものは待たない', () => {
    expect(isSettling({ state: 'processing' }, ago(600), now)).toBe(true)
    expect(isSettling({ state: 'unknown' }, ago(600), now)).toBe(true)
    expect(isSettling({ state: 'ready' }, ago(1), now)).toBe(false)
    expect(isSettling({ state: 'blocked', reason: '' }, ago(1), now)).toBe(false)
  })

  it('YouTube に見つからない動画は、上げてから1時間だけ待つ', () => {
    expect(isSettling({ state: 'missing' }, ago(59), now)).toBe(true)
    expect(isSettling({ state: 'missing' }, ago(60), now)).toBe(false)
  })
})

describe('移した動画の進み具合', () => {
  const now = new Date('2026-12-26T03:00:00Z')
  const video = (state: 'ready' | 'processing' | 'missing' | 'other-channel', over: { sourceUrl?: null; createdAt?: Date } = {}) => ({ sourceUrl: 'https://v.example/videos/a.mov', createdAt: now, condition: { state }, ...over })
  const waiting = { original: true, copy: false }
  const replaced = { original: false, copy: true }

  it('入れ替わる前は、待てば再生できるものだけを待っている扱いにする', () => {
    expect(moveStage(video('processing'), waiting, now)).toBe('waiting')
    expect(moveStage(video('ready'), waiting, now)).toBe('waiting')
    expect(moveStage(video('missing'), waiting, now)).toBe('waiting')
    expect(moveStage(video('missing', { createdAt: new Date('2026-12-25T03:00:00Z') }), waiting, now)).toBe('kept')
    expect(moveStage(video('other-channel'), waiting, now)).toBe('kept')
  })

  it('元の動画を消せるのは、入れ替わって再生できるものだけ。再生できなくなったものは区別する', () => {
    expect(moveStage(video('ready'), replaced, now)).toBe('switched')
    expect(moveStage(video('missing'), replaced, now)).toBe('broken')
    expect(moveStage(video('other-channel'), replaced, now)).toBeNull()
    expect(moveStage(video('ready'), { original: false, copy: false }, now)).toBeNull()
    expect(moveStage(video('ready'), { original: true, copy: true }, now)).toBe('waiting')
    expect(moveStage(video('ready', { sourceUrl: null }), replaced, now)).toBeNull()
  })
})

describe('このサイトから見た動画の状態', () => {
  const remote = { channelId: 'UCa', uploadStatus: 'processed', privacy: 'unlisted', reason: null, duration: 'PT1M', blockedIn: [], allowedIn: null }
  it('記録か、YouTube での持ち主が、いまのチャンネルと違えば区別する', () => {
    expect(siteVideoCondition({ channelId: 'UCa' }, remote, 'UCa')).toEqual({ state: 'ready' })
    expect(siteVideoCondition({ channelId: 'UCb' }, remote, 'UCa')).toEqual({ state: 'other-channel' })
    expect(siteVideoCondition({ channelId: 'UCa' }, { ...remote, channelId: 'UCb' }, 'UCa')).toEqual({ state: 'other-channel' })
    expect(siteVideoCondition({ channelId: 'UCa' }, undefined, 'UCa')).toEqual({ state: 'missing' })
  })
})
