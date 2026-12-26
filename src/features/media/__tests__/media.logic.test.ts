import {
  UPLOAD_PART_BYTES,
  buildVideoKey,
  checkUploadedParts,
  cleanVideoMeta,
  deletableVideoKeys,
  fileKind,
  fitWithin,
  formatBytes,
  formatDuration,
  formatRemaining,
  isHeavyVideo,
  isVideoKey,
  posterKeyOf,
  sniffImageType,
  videoExtensionOf,
} from '../media.logic'

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [5, '0:05'],
    [65, '1:05'],
    [3599.6, '1:00:00'],
    [3723, '1:02:03'],
  ])('%p 秒 → %s', (seconds, expected) => expect(formatDuration(seconds)).toBe(expected))

  it.each([null, undefined, NaN, -1, Infinity])('%p は空文字', (value) => expect(formatDuration(value)).toBe(''))
})

describe('formatBytes / formatRemaining', () => {
  it('大きさを読みやすい単位にする', () => {
    expect(formatBytes(500)).toBe('1KB')
    expect(formatBytes(13.2 * 1024 * 1024)).toBe('13.2MB')
    expect(formatBytes(1.25 * 1024 ** 3)).toBe('1.3GB')
  })

  it('残り時間の目安', () => {
    expect(formatRemaining(20)).toBe('1分未満')
    expect(formatRemaining(61)).toBe('約2分')
    expect(formatRemaining(3600 + 61)).toBe('約1時間2分')
    expect(formatRemaining(7199)).toBe('約2時間')
    expect(formatRemaining(NaN)).toBe('')
  })
})

describe('fitWithin', () => {
  it('長辺が上限を超えるときだけ、縦横比を保って縮める', () => {
    expect(fitWithin(4032, 3024, 2048)).toEqual({ width: 2048, height: 1536 })
    expect(fitWithin(3024, 4032, 2048)).toEqual({ width: 1536, height: 2048 })
    expect(fitWithin(1200, 800, 2048)).toEqual({ width: 1200, height: 800 })
    expect(fitWithin(2048, 100, 2048)).toEqual({ width: 2048, height: 100 })
  })

  it('極端に細長くても 0 にならない', () => {
    expect(fitWithin(10000, 1, 2048).height).toBe(1)
  })
})

describe('動画の保存キー', () => {
  it('サーバーが作ったキーは通る', () => {
    const key = buildVideoKey(new Date('2026-12-25T00:00:00Z'), 'a1b2c3d4e5f6', 'mp4')
    expect(key).toBe('videos/1798156800000-a1b2c3d4e5f6.mp4')
    expect(isVideoKey(key)).toBe(true)
  })

  it.each([
    'videos/../secret.mp4',
    'videos/1798156800000-a1b2c3d4e5f6.mp4/../../x',
    'avatars/1798156800000-a1b2c3d4e5f6.mp4',
    'videos/1798156800000-a1b2c3d4e5f6.exe',
    'videos/1798156800000-A1B2C3D4E5F6.mp4',
    '/videos/1798156800000-a1b2c3d4e5f6.mp4',
    '',
    null,
    42,
  ])('他の場所や形の違うキーは通さない: %p', (key) => expect(isVideoKey(key)).toBe(false))

  it('静止画のキーは動画のキーから決まる', () => {
    expect(posterKeyOf('videos/1798156800000-a1b2c3d4e5f6.mov')).toBe('videos/1798156800000-a1b2c3d4e5f6-poster.jpg')
  })

  it.each([
    ['live.MP4', 'mp4'],
    ['IMG_0001.MOV', 'mov'],
    ['a.b.webm', 'webm'],
  ])('%s の拡張子は %s', (name, ext) => expect(videoExtensionOf(name)).toBe(ext))

  it.each(['movie.avi', 'movie', 'movie.mp4.exe', ''])('%p は受け付けない', (name) => expect(videoExtensionOf(name)).toBeNull())
})

describe('checkUploadedParts', () => {
  const full = (partNumber: number) => ({ partNumber, size: UPLOAD_PART_BYTES })

  it('連番で、最後以外が同じ大きさなら問題なし', () => {
    expect(checkUploadedParts([full(1), full(2), { partNumber: 3, size: 123 }])).toBeNull()
    expect(checkUploadedParts([{ partNumber: 1, size: 5 }])).toBeNull()
    expect(checkUploadedParts([full(1), full(2)])).toBeNull()
  })

  it('1つも届いていなければ理由を返す', () => {
    expect(checkUploadedParts([])).toBe('データが届いていません')
  })

  it('途中が抜けていたら、何番目かを返す', () => {
    expect(checkUploadedParts([full(1), full(3)])).toContain('2 番目')
  })

  it('途中のパートの大きさが違えば理由を返す', () => {
    expect(checkUploadedParts([full(1), { partNumber: 2, size: 100 }, full(3)])).toContain('2 番目')
  })

  it('末尾が大きすぎる・空のときは理由を返す', () => {
    expect(checkUploadedParts([full(1), { partNumber: 2, size: UPLOAD_PART_BYTES + 1 }])).toContain('末尾')
    expect(checkUploadedParts([full(1), { partNumber: 2, size: 0 }])).toContain('末尾')
  })

  it('上限を超える数は受け付けない', () => {
    const parts = Array.from({ length: 1025 }, (_, i) => full(i + 1))
    expect(checkUploadedParts(parts)).toBe('動画が大きすぎます')
  })
})

describe('sniffImageType', () => {
  it('中身の先頭で種類を判定する', () => {
    expect(sniffImageType(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0))?.ext).toBe('jpg')
    expect(sniffImageType(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))?.ext).toBe('png')
    expect(sniffImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]))?.ext).toBe('webp')
    expect(sniffImageType(Uint8Array.of(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0))?.ext).toBe('gif')
  })

  it('画像でないもの（HTML・SVG・空）は null', () => {
    const text = (value: string) => Uint8Array.from(Buffer.from(value, 'utf8'))
    expect(sniffImageType(text('<svg onload=alert(1)>'))).toBeNull()
    expect(sniffImageType(text('<!doctype html>'))).toBeNull()
    expect(sniffImageType(new Uint8Array())).toBeNull()
  })
})

describe('cleanVideoMeta', () => {
  it('妥当な値はそのまま（長さは 0.1 秒単位）', () => {
    expect(cleanVideoMeta({ width: 1280, height: 720, duration: 3600.04 })).toEqual({ width: 1280, height: 720, duration: 3600 })
  })

  it('数値でない・範囲外の値は null にする', () => {
    expect(cleanVideoMeta({ width: '1280', height: 720, duration: -1 })).toEqual({ width: null, height: null, duration: null })
    expect(cleanVideoMeta({ width: 1e9, height: 720, duration: NaN })).toEqual({ width: null, height: null, duration: null })
    expect(cleanVideoMeta({})).toEqual({ width: null, height: null, duration: null })
  })
})

describe('deletableVideoKeys', () => {
  const original = 'videos/1766620800000-abcdefgh.mp4'
  const optimized = 'videos/1766620900000-ijklmnop.mp4'

  it('動画本体と、その静止画を消す対象にする', () => {
    expect(deletableVideoKeys([original])).toEqual([original, 'videos/1766620800000-abcdefgh-poster.jpg'])
  })

  it('再生用に変換した動画があれば、それと静止画も対象にする', () => {
    expect(deletableVideoKeys([original, optimized])).toEqual([
      original,
      'videos/1766620800000-abcdefgh-poster.jpg',
      optimized,
      'videos/1766620900000-ijklmnop-poster.jpg',
    ])
  })

  it('以前のサイトが付けた名前（乱数が短い・拡張子が大文字）も対象にする', () => {
    expect(deletableVideoKeys(['videos/1768492560062-k3x9qa.mov', 'videos/1791821098426-0h2v1.MP4'])).toEqual([
      'videos/1768492560062-k3x9qa.mov',
      'videos/1768492560062-k3x9qa-poster.jpg',
      'videos/1791821098426-0h2v1.MP4',
      'videos/1791821098426-0h2v1-poster.jpg',
    ])
  })

  it('このサイトが付けた名前でないもの（形の違う名前・ほかのフォルダ・さかのぼる指定）には触らない', () => {
    expect(deletableVideoKeys(['videos/live-a.mp4', 'avatars/x.jpg', 'videos/../secret.mp4', null, undefined])).toEqual([])
    // 元の動画の名前の形が違っても、変換したものだけは消す
    expect(deletableVideoKeys(['videos/live-a.mp4', optimized])).toEqual([optimized, 'videos/1766620900000-ijklmnop-poster.jpg'])
  })

  it('同じものが重なっても、1回だけにする', () => {
    expect(deletableVideoKeys([original, original])).toHaveLength(2)
  })
})

describe('isHeavyVideo（軽くしたほうがよい動画か）', () => {
  const video = (over: Partial<Parameters<typeof isHeavyVideo>[0]> = {}) => ({ url: 'https://v.example/videos/a.mp4', hasLightVersion: false, duration: 100, bytes: 30_000_000, ...over })

  it('このサイトで変換して送った動画（約2.4Mbps）は、対象にしない', () => expect(isHeavyVideo(video())).toBe(false))
  it('軽い動画がすでにあれば、元がどれだけ重くても対象にしない', () => expect(isHeavyVideo(video({ hasLightVersion: true, bytes: 900_000_000 }))).toBe(false))
  it('変換できずにそのまま送った重い動画（16Mbps）は、対象にする', () => expect(isHeavyVideo(video({ bytes: 200_000_000 }))).toBe(true))
  it('4Mbps ちょうどは対象にせず、超えたら対象にする', () => {
    expect(isHeavyVideo(video({ bytes: 50_000_000 }))).toBe(false)
    expect(isHeavyVideo(video({ bytes: 50_000_001 }))).toBe(true)
  })
  it.each([[{ duration: null }], [{ bytes: null }], [{ duration: 0 }]])('大きさか長さの記録が無い、以前の動画は対象にする: %p', (over) => expect(isHeavyVideo(video(over))).toBe(true))
  it('.mov は、軽くても対象にする（再生できない端末があるため）。拡張子の大文字・小文字は問わない', () => {
    expect(isHeavyVideo(video({ url: 'https://v.example/videos/a.MOV' }))).toBe(true)
    expect(isHeavyVideo(video({ url: 'https://v.example/videos/a.MP4' }))).toBe(false)
  })
})

describe('fileKind', () => {
  it.each([
    ['IMG_0001.HEIC', '', 'photo'],
    ['photo', 'image/jpeg', 'photo'],
    ['IMG_0002.MOV', '', 'video'],
    ['clip', 'video/mp4', 'video'],
  ] as const)('%s（種類: "%s"）は、選んだ欄に関係なく %s', (name, type, expected) => {
    expect(fileKind({ name, type }, 'photo')).toBe(expected)
    expect(fileKind({ name, type }, 'video')).toBe(expected)
  })

  it('手がかりが無いものは、欄のとおりに扱う（写真の欄で選んだ書類を、動画として YouTube に送らない）', () => {
    expect(fileKind({ name: '楽譜.pdf', type: 'application/pdf' }, 'photo')).toBe('photo')
    expect(fileKind({ name: 'IMG_0003.dng', type: '' }, 'photo')).toBe('photo')
    expect(fileKind({ name: 'clip.3gp', type: '' }, 'video')).toBe('video')
  })
})
