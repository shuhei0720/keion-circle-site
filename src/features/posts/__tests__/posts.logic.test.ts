import { ValidationError } from '@/lib/errors'
import { parseWallClock } from '@/lib/wallclock'
import type { ScheduleDetail } from '@/features/schedule/schedule.types'
import { buildPostCopyText, buildReportDraft, extractYouTubeId, limitNotice, monthLabel, monthRange, parsePostInput, publishedFirst, splitMediaByStore, videosWithoutThumbnail } from '../posts.logic'
import type { YouTubeVideo } from '../posts.types'

describe('extractYouTubeId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
    ['https://youtube.com/watch?v=aqz-KE-bpKQ&t=30s', 'aqz-KE-bpKQ'],
    ['https://m.youtube.com/watch?v=aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
    ['https://youtu.be/aqz-KE-bpKQ?si=abc', 'aqz-KE-bpKQ'],
    ['https://www.youtube.com/shorts/aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
    ['https://www.youtube.com/live/aqz-KE-bpKQ?feature=share', 'aqz-KE-bpKQ'],
    ['https://www.youtube.com/embed/aqz-KE-bpKQ', 'aqz-KE-bpKQ'],
    ['  https://youtu.be/aqz-KE-bpKQ  ', 'aqz-KE-bpKQ'],
  ])('%s → %s', (url, id) => {
    expect(extractYouTubeId(url)).toBe(id)
  })

  it.each([
    'https://example.com/watch?v=aqz-KE-bpKQ',
    'https://youtube.com.evil.example/watch?v=aqz-KE-bpKQ',
    'https://www.youtube.com/results?search_query=課題曲',
    'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v="><script>',
    'javascript:alert(1)',
    'youtu.be/aqz-KE-bpKQ',
    '',
  ])('YouTube の動画でない %p は null', (url) => {
    expect(extractYouTubeId(url)).toBeNull()
  })
})

describe('monthRange', () => {
  it('その月の日本時刻 1日 0:00 から翌月 1日 0:00 まで（本来の時刻）', () => {
    const range = monthRange('2026-12')!
    expect(range.from.toISOString()).toBe('2026-11-30T15:00:00.000Z')
    expect(range.before.toISOString()).toBe('2026-12-31T15:00:00.000Z')
  })

  it.each([null, undefined, '', '2026-13', '2026-1', '2026/12', "2026-12'; DROP"])('読めない値 %p は null', (month) => {
    expect(monthRange(month)).toBeNull()
  })

  it('monthLabel', () => {
    expect(monthLabel('2026-03')).toBe('2026年3月')
  })
})

describe('parsePostInput', () => {
  const rules = { imageBase: 'https://abc.supabase.co/storage/v1/object/public/avatars', videoBase: 'https://videos.example.com' }
  const base = {
    title: ' 12月 定期練習 ',
    content: '本文\r\n2行目 ',
    youtubeUrls: ['https://youtu.be/aqz-KE-bpKQ'],
    videoUrls: ['https://videos.example.com/videos/1766620800000-abcdefgh.mp4'],
    images: ['https://abc.supabase.co/storage/v1/object/public/avatars/event-reports/1766620800000-0123456789ab.jpg'],
    participantIds: ['u1', 'u2', 'u1'],
    status: 'published',
  }

  it('空白と改行コードを整え、重複を除く', () => {
    const input = parsePostInput(base, rules)
    expect(input.title).toBe('12月 定期練習')
    expect(input.content).toBe('本文\n2行目')
    expect(input.participantIds).toEqual(['u1', 'u2'])
    expect(input.status).toBe('published')
    expect(input.source).toBeNull()
  })

  it('下書きとして保存できる。知らない値は下書きにする（意図せず公開しない）', () => {
    expect(parsePostInput({ ...base, status: 'draft' }, rules).status).toBe('draft')
    expect(parsePostInput({ ...base, status: 'なにか' }, rules).status).toBe('draft')
    expect(parsePostInput({ ...base, status: undefined }, rules).status).toBe('draft')
  })

  it('本文は空でもよい（写真だけの報告）', () => {
    expect(parsePostInput({ ...base, content: '' }, rules).content).toBe('')
  })

  it.each([
    [{ title: '  ' }, 'タイトル'],
    [{ title: 'あ'.repeat(101) }, '100文字'],
    [{ content: 'あ'.repeat(20001) }, '長すぎ'],
    [{ youtubeUrls: ['https://example.com/video'] }, 'YouTube'],
    [{ images: ['https://evil.example/pixel.gif'] }, '写真'],
    [{ images: ['javascript:alert(1)'] }, '写真'],
    [{ images: ['https://abc.supabase.co/storage/v1/object/public/avatars-evil/a.jpg'] }, '写真'],
    [{ videoUrls: ['https://videos.example.com.evil.example/a.mp4'] }, '動画'],
    // 保存先は合っていても、サーバーが付けた名前でないものは受け付けない
    [{ images: ['https://abc.supabase.co/storage/v1/object/public/avatars/event-reports/a.jpg'] }, '写真'],
    [{ images: ['https://abc.supabase.co/storage/v1/object/public/avatars/avatars/cmuser123_1766620800000.jpg'] }, '写真'],
    [{ images: ['https://abc.supabase.co/storage/v1/object/public/avatars/event-reports/1766620800000-0123456789ab.jpg?1'] }, '写真'],
    [{ images: ['https://abc.supabase.co/storage/v1/object/public/avatars/event-reports/../avatars/1766620800000-0123456789ab.jpg'] }, '写真'],
    [{ videoUrls: ['https://videos.example.com/videos/a.mp4'] }, '動画'],
    [{ videoUrls: ['https://videos.example.com/videos/1766620800000-abcdefgh.mp4?x=1'] }, '動画'],
    [{ videoUrls: ['https://videos.example.com/videos/1766620800000-abcdefgh-poster.jpg'] }, '動画'],
  ])('不正な入力 %p は拒否する', (override, message) => {
    expect(() => parsePostInput({ ...base, ...override }, rules)).toThrow(ValidationError)
    expect(() => parsePostInput({ ...base, ...override }, rules)).toThrow(message)
  })

  it('編集前から付いていた URL は、いまの保存先や名前の決まりと違っていても残せる', () => {
    const old = 'https://old-bucket.example.com/videos/old.mp4'
    expect(parsePostInput({ ...base, videoUrls: [old] }, { ...rules, existing: [old] }).videoUrls).toEqual([old])
    const oldImage = 'https://abc.supabase.co/storage/v1/object/public/avatars/event-reports/IMG_0001.jpeg'
    expect(parsePostInput({ ...base, images: [oldImage] }, { ...rules, existing: [oldImage] }).images).toEqual([oldImage])
  })

  it('配列でない値が来ても落ちない', () => {
    const input = parsePostInput({ ...base, youtubeUrls: 'x', videoUrls: null, images: undefined, participantIds: 3 }, rules)
    expect(input).toMatchObject({ youtubeUrls: [], videoUrls: [], images: [], participantIds: [] })
  })

  it('報告のもとになった予定を受け取る。種類が不正なら無視する', () => {
    expect(parsePostInput({ ...base, sourceKind: 'event', sourceId: 'e1' }, rules).source).toEqual({ kind: 'event', id: 'e1' })
    expect(parsePostInput({ ...base, sourceKind: 'x', sourceId: 'e1' }, rules).source).toBeNull()
    expect(parsePostInput({ ...base, sourceKind: 'event', sourceId: '' }, rules).source).toBeNull()
  })
})

describe('buildReportDraft', () => {
  const person = (id: string, name: string | null) => ({ id, name, avatarUrl: null })
  const schedule: ScheduleDetail = {
    version: '2026-12-01T00:00:00.000Z',
    kind: 'activity', id: 's1', title: '定期練習', date: parseWallClock('2026-12-23T19:00'), location: 'スタジオ（梅田）', locationUrl: null,
    counts: { yes: 2, maybe: 1, no: 1 }, myStatus: null, myAnsweredAt: null, commentCount: 0, reportPostId: null, draftPostId: null,
    content: '年内最後の練習です。', songs: [], comments: [], createdBy: null,
    attendees: [
      { user: person('u1', '佐藤 健'), status: 'yes' },
      { user: person('u2', '鈴木 美咲'), status: 'maybe' },
      { user: person('u3', '高橋 翔'), status: 'no' },
      { user: person('u4', null), status: 'yes' },
    ],
  }

  it('題名に日付と予定名が入る', () => {
    expect(buildReportDraft(schedule).title).toBe('12月23日 定期練習 活動報告')
  })

  it('日時は保存された数字のまま。19:00 の予定が翌日にならない', () => {
    expect(buildReportDraft(schedule).content).toContain('日時: 2026年12月23日(水) 19:00')
  })

  it('参加と答えた人だけを参加者にする（未定・不参加は含めない）', () => {
    const draft = buildReportDraft(schedule)
    expect(draft.participantIds).toEqual(['u1', 'u4'])
    expect(buildReportDraft({ ...schedule, attendees: schedule.attendees.filter((attendee) => attendee.status !== 'yes') }).participantIds).toEqual([])
  })

  it('書きかけを促す案内文を入れない（そのまま公開できる）', () => {
    expect(buildReportDraft(schedule).content).not.toMatch(/記入してください|ここに/)
  })

  it('参加した人の名前と予定の内容は、本文に入れない（参加メンバーの欄に出る・開催前の案内のため）', () => {
    expect(buildReportDraft(schedule).content).toBe('日時: 2026年12月23日(水) 19:00\n場所: スタジオ（梅田）')
  })

  it('題名が長くても、絵文字の途中で切らない', () => {
    const { title } = buildReportDraft({ ...schedule, date: null, title: `${'あ'.repeat(99)}🎸` })
    expect(title).toBe('あ'.repeat(99))
  })

  it('ライブは課題曲と担当を入れる', () => {
    const draft = buildReportDraft({
      ...schedule, kind: 'event',
      songs: [{ title: '課題曲A', sheetUrl: '', youtubeUrl: '', parts: [{ instrument: 'vocal', player: '渡辺' }, { instrument: 'drums', player: '' }] }],
    })
    expect(draft.content).toContain('課題曲1: 課題曲A（🎤\u00a0渡辺）')
  })

  it('日付の無い予定でも作れる', () => {
    const draft = buildReportDraft({ ...schedule, date: null })
    expect(draft.title).toBe('定期練習 活動報告')
    expect(draft.content).not.toContain('日時:')
  })
})

describe('buildPostCopyText', () => {
  it('YouTube があれば一覧にし、最後に報告のページを付ける', () => {
    const text = buildPostCopyText({ title: '定期練習', content: '本文', youtubeUrls: ['https://youtu.be/a', 'https://youtu.be/b'] }, 'https://example.com/posts/p1')
    expect(text).toBe('【定期練習】\n\n本文\n\n【軽音動画】\n1. https://youtu.be/a\n2. https://youtu.be/b\n\n【大阪軽音部Webサイト】\nhttps://example.com/posts/p1')
  })

  it('本文の行頭にある見出しの記号は外す。文の途中の # は残す', () => {
    const content = '# 9月練習 活動報告\n日時: 9月5日\n## 内容\n#1 スタジオで合わせました\n次は曲 # 2 から'
    expect(buildPostCopyText({ title: '9月練習', content, youtubeUrls: [] }, 'https://example.com/posts/p1')).toBe(
      '【9月練習】\n\n9月練習 活動報告\n日時: 9月5日\n内容\n#1 スタジオで合わせました\n次は曲 # 2 から\n\n【大阪軽音部Webサイト】\nhttps://example.com/posts/p1'
    )
  })

  it('YouTube が無ければその節を出さない', () => {
    expect(buildPostCopyText({ title: '定期練習', content: '', youtubeUrls: [] }, 'https://example.com/posts/p1')).toBe('【定期練習】\n\n【大阪軽音部Webサイト】\nhttps://example.com/posts/p1')
  })
})

describe('splitMediaByStore', () => {
  const stores = { imageBase: 'https://img.example/storage/v1/object/public/avatars', videoBase: 'https://video.example' }

  it('写真の保存先のものと、動画の保存先のものに分ける', () => {
    const image = `${stores.imageBase}/event-reports/1.jpg`
    const video = `${stores.videoBase}/videos/1766620800000-abcdefgh.mp4`
    expect(splitMediaByStore([video, image], stores)).toEqual({ images: [image], videos: [video] })
  })

  it('外部の URL は、どちらにも入れない（消す対象にしない）', () => {
    expect(splitMediaByStore(['https://evil.example/x.jpg', 'https://video.example.evil.test/videos/a.mp4'], stores)).toEqual({ images: [], videos: [] })
  })

  it('保存先が未設定のときは、何も一致させない', () => {
    expect(splitMediaByStore(['/videos/a.mp4', 'https://x.example/a.jpg'], { imageBase: '', videoBase: '' })).toEqual({ images: [], videos: [] })
  })
})

describe('publishedFirst', () => {
  it('公開中を先にし、その中の順は変えない', () => {
    const posts = [['a', 'draft'], ['b', 'published'], ['c', 'draft'], ['d', 'published']].map(([id, status]) => ({ id, status }))
    expect(publishedFirst(posts).map(({ id }) => id)).toEqual(['b', 'd', 'a', 'c'])
  })
})

describe('limitNotice', () => {
  it('付けていない動画が全部、あとで自動で付くときだけ、画面を閉じてよいと書く', () => {
    expect(limitNotice(3, 3)).toBe('残りの3本は、毎日 朝4時ごろに自動で付きます。この画面は閉じてかまいません。')
    expect(limitNotice(3, 4)).toBe('写真を取った3本は、毎日 朝4時ごろに自動で付きます。')
  })

  it('上限に当たった動画が無ければ、何も出さない', () => {
    expect(limitNotice(0, 0)).toBeNull()
    expect(limitNotice(0, 2)).toBeNull()
  })
})

describe('videosWithoutThumbnail', () => {
  const post = (day: number, number: number, published = true) => ({ id: `post-${day}`, title: `${day}日の報告`, date: new Date(Date.UTC(2026, 8, day)), number, published })
  const video = (id: string, over: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
    id,
    title: id,
    createdAt: new Date(Date.UTC(2026, 8, 1)),
    duration: 60,
    condition: { state: 'ready' },
    sourceUrl: null,
    hasPhotos: false,
    hasThumbnail: false,
    post: post(1, 1),
    replaces: null,
    move: null,
    ...over,
  })

  it('新しい報告から、報告の中の順に並べる。元の動画が残っていれば、その URL も渡す', () => {
    const videos = [video('old', { post: post(1, 1) }), video('second', { post: post(13, 2) }), video('first', { post: post(13, 1), sourceUrl: 'https://media/first.mp4' })]
    const [first, ...rest] = videosWithoutThumbnail(videos)
    expect(first).toEqual({ id: 'first', url: 'https://www.youtube.com/watch?v=first', original: 'https://media/first.mp4', postId: 'post-13', postTitle: '13日の報告', postDate: post(13, 1).date, number: 1 })
    expect(rest.map(({ id }) => id)).toEqual(['second', 'old'])
  })

  it('写真を取ったあと、YouTube に付けられなかった動画も出す。元の動画は読み直させない', () => {
    expect(videosWithoutThumbnail([video('a', { hasPhotos: true, sourceUrl: 'https://media/a.mp4' })])).toMatchObject([{ id: 'a', original: null }])
  })

  it.each<[string, Partial<YouTubeVideo>, number]>([
    ['再生できない動画も、付けておく', { condition: { state: 'blocked', reason: '権利の理由' } }, 1],
    ['状態が分からなくても、出す', { condition: { state: 'unknown' } }, 1],
    ['もう付いている', { hasPhotos: true, hasThumbnail: true }, 0],
    ['どの報告にも付いていない', { post: null }, 0],
    ['下書きの動画', { post: post(1, 1, false) }, 0],
    ['YouTube に無い', { condition: { state: 'missing' } }, 0],
    ['前につないでいたチャンネルの動画', { condition: { state: 'other-channel' } }, 0],
  ])('%s', (_name, over, count) => {
    expect(videosWithoutThumbnail([video('a', over)])).toHaveLength(count)
  })
})
