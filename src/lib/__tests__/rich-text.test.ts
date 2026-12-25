import { parseRichText, stripTags } from '@/lib/rich-text'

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

  it('# で始まる行は見出し（記号は表示しない）', () => {
    expect(parseRichText('# 活動報告')[0]).toEqual({ kind: 'heading', segments: [{ type: 'text', value: '活動報告' }] })
    expect(parseRichText('#タグのような行')[0].kind).toBe('text')
  })

  it('HTML タグは取り除き、中の文字だけ残す', () => {
    const lines = parseRichText('<script>alert(1)</script><b>太字</b>1行目<br>2行目<img src=x onerror=alert(1)>')
    expect(lines.map((l) => l.segments.map((s) => (s.type === 'text' ? s.value : s.href)).join(''))).toEqual(['alert(1)太字1行目', '2行目'])
  })

  it('取り除いたあとにつながって現れるタグも、残さない', () => {
    expect(stripTags('<<b>script>alert(1)<<b>/script>')).toBe('alert(1)')
  })

  it('不等号を使った普通の文は消さない', () => {
    expect(stripTags('テンポ 120 < 140 > 100 です')).toBe('テンポ 120 < 140 > 100 です')
  })

  it('空・null は空の配列', () => {
    expect(parseRichText('')).toEqual([])
    expect(parseRichText(null)).toEqual([])
  })
})
