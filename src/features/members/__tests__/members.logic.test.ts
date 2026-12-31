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

  it('重複・文字列でない値は捨てる', () => {
    expect(parseProfileInput(input({ instruments: ['ベース', 'ベース', 3, null, '  '] })).instruments).toEqual(['ベース'])
    expect(parseProfileInput(input({ instruments: 'ベース' })).instruments).toEqual([])
  })

  describe('「その他」に書いた楽器', () => {
    const instrumentsOf = (instruments: unknown, otherInstruments?: unknown) => parseProfileInput(input({ instruments, otherInstruments })).instruments

    it('書いた名前を、一覧の楽器のうしろに保存する。「その他」は、名前が代わりになるので保存しない', () => {
      expect(instrumentsOf(['その他', 'ベース'], [' タンバリン ', '', 'カズー'])).toEqual(['ベース', 'タンバリン', 'カズー'])
    })

    it('半角カナで書いても、同じ楽器は同じ名前にする', () => {
      expect(instrumentsOf(['その他'], ['ﾀﾝﾊﾞﾘﾝ', 'タンバリン', 'ﾄﾞﾗﾑ'])).toEqual(['ドラム', 'タンバリン'])
    })

    it('絵文字を並べて長くした名前は、印を外して読まずに断る', () => {
      expect(() => instrumentsOf(['その他'], [`${'🎸'.repeat(20_000)}x`])).toThrow('楽器の名前は20文字以内')
      expect(() => instrumentsOf([`${'🎸'.repeat(20_000)}x`])).toThrow('楽器の名前は20文字以内')
    })

    it('重ねる記号を並べて長くした名前は、幅をそろえずに断る', () => {
      const long = `a${'\u0301'.repeat(20_000)}${'\u0316'.repeat(20_000)}`
      const normalize = jest.spyOn(String.prototype, 'normalize')
      expect(() => instrumentsOf(['その他'], [long])).toThrow('楽器の名前は20文字以内')
      expect(() => instrumentsOf([long])).toThrow('楽器の名前は20文字以内')
      // 幅をそろえるのは、短い「その他」だけ
      expect(normalize.mock.contexts.map(String)).toEqual(['その他'])
      normalize.mockRestore()
    })

    it('何も書かなければ、「その他」のまま', () => {
      expect(instrumentsOf(['ベース', 'その他'], ['', '  '])).toEqual(['ベース', 'その他'])
      expect(instrumentsOf(['その他'])).toEqual(['その他'])
    })

    it('「その他」のチェックを外したら、欄に残っている名前は保存しない', () => {
      expect(instrumentsOf(['ベース'], ['タンバリン'])).toEqual(['ベース'])
    })

    it('一覧にある楽器を書いたら、一覧の楽器として保存する（印が付いていても）', () => {
      expect(instrumentsOf(['その他'], ['ドラム', '🎸ベース'])).toEqual(['ベース', 'ドラム'])
      // 欄に「その他」と書いただけなら、何も書いていないのと同じ
      expect(instrumentsOf(['その他'], ['その他'])).toEqual(['その他'])
    })

    it('同じ名前は1つにする', () => {
      expect(instrumentsOf(['その他'], ['タンバリン', 'タンバリン', '🎵タンバリン'])).toEqual(['タンバリン'])
    })

    it('選んだ楽器の中に、一覧に無い名前が入っていても受ける（AI は、こちらで渡す）', () => {
      expect(instrumentsOf(['タンバリン', 'ベース'])).toEqual(['ベース', 'タンバリン'])
      expect(instrumentsOf(['タンバリン', 'その他'])).toEqual(['タンバリン'])
    })

    it('名前は20文字まで・5つまで', () => {
      expect(instrumentsOf(['その他'], ['あ'.repeat(20)])).toEqual(['あ'.repeat(20)])
      expect(() => instrumentsOf(['その他'], ['あ'.repeat(21)])).toThrow('楽器の名前は20文字以内')
      expect(instrumentsOf(['その他'], ['一', '二', '三', '四', '五'])).toHaveLength(5)
      expect(() => instrumentsOf(['その他'], ['一', '二', '三', '四', '五', '六'])).toThrow('「その他」の楽器は5つまでです')
    })

    it('名前の改行は空白にする', () => {
      expect(instrumentsOf(['その他'], ['タン\nバリン'])).toEqual(['タン バリン'])
    })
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

it('招待の文面には、登録の画面の URL が入る', () => {
  expect(inviteText('https://example.com')).toBe('BOLD 軽音のメンバーサイトです。日程調整・出欠・活動報告に使います。\n登録はこちら\nhttps://example.com/auth/signup')
})
