import { ValidationError } from '@/lib/errors'
import { inviteText, isOwnAvatarUrl, parseProfileInput, sortMembers } from '../members.logic'

const input = (over: Record<string, unknown> = {}) => ({ name: ' 高橋 翔 ', bio: ' ギター歴5年 ', instruments: ['ドラム', 'エレキギター'], emailNotifications: true, ...over })

describe('parseProfileInput', () => {
  it('前後の空白を取り、楽器は選択肢の並び順にそろえる', () => {
    expect(parseProfileInput(input())).toEqual({ name: '高橋 翔', bio: 'ギター歴5年', instruments: ['エレキギター', 'ドラム'], emailNotifications: true })
  })

  it('名前の改行は空白にする（一覧やメールで行が崩れる）', () => {
    expect(parseProfileInput(input({ name: '高橋\n翔' })).name).toBe('高橋 翔')
  })

  it('自己紹介が空なら null にする', () => {
    expect(parseProfileInput(input({ bio: '   ' })).bio).toBeNull()
  })

  it('選択肢にない楽器・重複・文字列でない値は捨てる', () => {
    expect(parseProfileInput(input({ instruments: ['ベース', 'ベース', 'カスタネット', 3, null] })).instruments).toEqual(['ベース'])
    expect(parseProfileInput(input({ instruments: 'ベース' })).instruments).toEqual([])
  })

  it('お知らせメールは、true のときだけ ON', () => {
    expect(parseProfileInput(input({ emailNotifications: 'true' })).emailNotifications).toBe(false)
    expect(parseProfileInput(input({ emailNotifications: undefined })).emailNotifications).toBe(false)
  })

  it.each([
    ['名前が空', { name: '  ' }, '名前を入力してください'],
    ['名前が41文字', { name: 'あ'.repeat(41) }, '40文字以内'],
    ['自己紹介が1001文字', { bio: 'あ'.repeat(1001) }, '1000文字以内'],
  ])('%s ときはエラー', (_name, over, message) => {
    expect(() => parseProfileInput(input(over))).toThrow(ValidationError)
    expect(() => parseProfileInput(input(over))).toThrow(message)
  })

  it('名前40文字・自己紹介1000文字ちょうどは通る', () => {
    const parsed = parseProfileInput(input({ name: 'あ'.repeat(40), bio: 'い'.repeat(1000) }))
    expect(parsed.name).toHaveLength(40)
    expect(parsed.bio).toHaveLength(1000)
  })
})

describe('isOwnAvatarUrl', () => {
  const base = 'https://example.supabase.co/storage/v1/object/public/avatars'

  it('本人がアップロードしたアイコンの URL は通る', () => {
    expect(isOwnAvatarUrl(`${base}/avatars/user1_1766620800000.jpg`, 'user1', base)).toBe(true)
  })

  it('以前のサイトが付けた名前（.jpeg）のアイコンも、本人のものとして通る', () => {
    expect(isOwnAvatarUrl(`${base}/avatars/user1_1766620800000.jpeg`, 'user1', base)).toBe(true)
  })

  it.each([
    ['ほかの人のアイコン', `${base}/avatars/user2_1766620800000.jpg`],
    ['ID が前方一致するだけの別人', `${base}/avatars/user10_1766620800000.jpg`],
    ['活動報告の写真', `${base}/event-reports/1766620800000-abcdef.jpg`],
    ['外部の画像', 'https://evil.example/avatars/user1_1766620800000.jpg'],
    ['パスをさかのぼる指定', `${base}/avatars/user1_1766620800000.jpg/../../x.jpg`],
    ['クエリつき', `${base}/avatars/user1_1766620800000.jpg?x=1`],
    ['対応していない拡張子', `${base}/avatars/user1_1766620800000.svg`],
  ])('%s は通さない', (_name, url) => {
    expect(isOwnAvatarUrl(url, 'user1', base)).toBe(false)
  })

  it('文字列でない値・保存先が未設定のときは通さない', () => {
    expect(isOwnAvatarUrl(null, 'user1', base)).toBe(false)
    expect(isOwnAvatarUrl('/avatars/user1_1766620800000.jpg', 'user1', '')).toBe(false)
  })
})

describe('sortMembers', () => {
  it('サイト管理者・管理者・メンバーの順、同じ役割は登録の古い順', () => {
    const member = (id: string, role: string, day: number) => ({ id, role, createdAt: new Date(Date.UTC(2026, 0, day)) })
    const sorted = sortMembers([member('m2', 'member', 5), member('a', 'admin', 9), member('m1', 'member', 2), member('s', 'site_admin', 20)])
    expect(sorted.map((m) => m.id)).toEqual(['s', 'a', 'm1', 'm2'])
  })
})

it('招待の文面には、登録の画面の URL が入る（LINE で押しても、いつものブラウザで開く）', () => {
  expect(inviteText('https://example.com')).toBe('BOLD 軽音のメンバーサイトです。日程調整・出欠・活動報告に使います。\n登録はこちら\nhttps://example.com/auth/signup?openExternalBrowser=1')
})
