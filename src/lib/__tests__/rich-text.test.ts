import { linkLabel, parseRichText } from '@/lib/rich-text'

describe('parseRichText', () => {
  it('行ごとに分け、空行も残す', () => {
    const lines = parseRichText('1行目\r\n\r\n3行目')
    expect(lines).toHaveLength(3)
    expect(lines[1].segments).toEqual([])
    expect(lines[2].segments).toEqual([{ type: 'text', value: '3行目' }])
  })

  it('URL をリンクにし、前後の文字はそのまま残す', () => {
    expect(parseRichText('地図は https://maps.example.com/x?y=1 です')[0].segments).toEqual([
      { type: 'text', value: '地図は ' },
      { type: 'link', href: 'https://maps.example.com/x?y=1' },
      { type: 'text', value: ' です' },
    ])
  })

  it.each([
    ['詳細はhttps://example.com/a。次回もよろしく', 'https://example.com/a', '。次回もよろしく'],
    ['（https://example.com/a）', 'https://example.com/a', '）'],
    ['見てね https://example.com/a.', 'https://example.com/a', '.'],
    ['「https://example.com/a」', 'https://example.com/a', '」'],
  ])('日本語の句読点やかっこを URL に含めない: %s', (text, href, rest) => {
    const segments = parseRichText(text)[0].segments
    expect(segments).toContainEqual({ type: 'link', href })
    expect(segments.at(-1)).toEqual({ type: 'text', value: rest })
  })

  it('URL の終わりに続く句読点は、いくつあっても落とす。途中の句読点は残す', () => {
    expect(parseRichText('https://example.com/a.b?c=1:2;!?,.:;')[0].segments).toEqual([
      { type: 'link', href: 'https://example.com/a.b?c=1:2' },
      { type: 'text', value: ';!?,.:;' },
    ])
    expect(parseRichText('https://...')[0].segments).toEqual([{ type: 'link', href: 'https://' }, { type: 'text', value: '...' }])
  })

  it('句読点が何万個も続く URL でも、時間を使わない', () => {
    // 句読点のあとに1文字あると、正規表現の `+$` は長さの2乗の時間がかかる（この長さで10秒ほど）
    const url = `https://a${'.'.repeat(100_000)}a`
    const started = Date.now()
    expect(parseRichText(url)[0].segments).toEqual([{ type: 'link', href: url }])
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('1行に複数の URL があってもすべてリンクにする', () => {
    const links = parseRichText('https://a.example/1 と https://b.example/2')[0].segments.filter((s) => s.type === 'link')
    expect(links).toEqual([
      { type: 'link', href: 'https://a.example/1' },
      { type: 'link', href: 'https://b.example/2' },
    ])
  })

  it('http(s) 以外はリンクにしない', () => {
    expect(parseRichText('javascript:alert(1) と ftp://example.com')[0].segments).toEqual([{ type: 'text', value: 'javascript:alert(1) と ftp://example.com' }])
  })

  it('見出しの記号のあとに空白が何万個続いても、時間を使わない', () => {
    // 行の途中に行の区切りの文字（U+2028）があると、見出しにならない。空白の1つ1つから読み直すと、長さの2乗の時間がかかる（この長さで数秒）
    const line = `# ${' '.repeat(100_000)}x\u2028y`
    const started = Date.now()
    expect(parseRichText(line)).toEqual([{ kind: 'text', segments: [{ type: 'text', value: line }] }])
    expect(parseRichText(`# ${' '.repeat(100_000)}見出し`)).toEqual([{ kind: 'heading', segments: [{ type: 'text', value: '見出し' }] }])
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('# で始まる行は見出し（記号は表示しない）', () => {
    expect(parseRichText('# 活動報告')[0]).toEqual({ kind: 'heading', segments: [{ type: 'text', value: '活動報告' }] })
    expect(parseRichText('#タグのような行')[0].kind).toBe('text')
  })

  it('< > で囲んだ文字も、書いたとおりに出す（<Aメロ> や <A> を消さない）', () => {
    for (const text of ['<Aメロ>が最高', '<A> から <B> へ', 'テンポ 120 < 140 > 100 です', '<b>太字</b>']) {
      expect(parseRichText(text)).toEqual([{ kind: 'text', segments: [{ type: 'text', value: text }] }])
    }
  })

  it('空・null は空の配列', () => {
    expect(parseRichText('')).toEqual([])
    expect(parseRichText(null)).toEqual([])
  })
})

describe('linkLabel（リンクに表示する文字）', () => {
  it.each([
    'https://www.google.com/maps/search/?api=1&query=%E6%A2%85%E7%94%B0',
    'https://www.google.co.jp/maps/place/x',
    'https://maps.google.com/?q=x',
    'https://maps.app.goo.gl/AbCdEf',
  ])('Google マップは「地図を開く」にする: %s', (href) => expect(linkLabel(href)).toBe('地図を開く'))

  it.each(['https://www.google.com.example.net/maps/x', 'https://example.com/www.google.com/maps/x', 'https://www.google.com/mapsx', 'http://maps.app.goo.gl.example.net/x'])(
    'Google マップに見せかけた URL は、そのまま見せる: %s',
    (href) => expect(linkLabel(href)).toBe(href)
  )

  it('48文字までは、そのまま。超えたら後ろを省く', () => {
    const url = (length: number) => 'https://example.com/'.padEnd(length, 'a')
    expect(linkLabel(url(48))).toBe(url(48))
    expect(linkLabel(url(49))).toBe(`${url(48)}…`)
  })

  it('サイトの名前が長くても、名前の途中では切らない', () => {
    const site = `https://${'a'.repeat(50)}.example.net`
    expect(linkLabel(`${site}/path`)).toBe(`${site}…`)
  })
})
