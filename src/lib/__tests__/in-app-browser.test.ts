import { clipForLine, inAppBrowserName, lineShareUrl, shareUrl } from '@/lib/in-app-browser'

describe('shareUrl', () => {
  it('LINE でいつものブラウザを開かせる印を付ける。元の URL の値は残す', () => {
    expect(shareUrl('https://example.com/polls/p1')).toBe('https://example.com/polls/p1?openExternalBrowser=1')
    expect(shareUrl('https://example.com/auth/signin?callbackUrl=%2Fpolls%2Fp1')).toBe('https://example.com/auth/signin?callbackUrl=%2Fpolls%2Fp1&openExternalBrowser=1')
  })

  it('もう付いているときは、重ねて付けない', () => {
    expect(shareUrl(shareUrl('https://example.com/posts/a'))).toBe('https://example.com/posts/a?openExternalBrowser=1')
  })
})

describe('inAppBrowserName', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/15.10.0', 'LINE'],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0 Mobile Safari/537.36 Line/15.10.0/IAB', 'LINE'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0 (iPhone16,1)', 'Instagram'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22F76 [FBAN/FBIOS;FBAV/500.0]', 'Facebook'],
  ])('アプリの中の画面を見分ける: %s', (userAgent, name) => {
    expect(inAppBrowserName(userAgent)).toBe(name)
  })

  it.each([
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Online/1.0',
    null,
  ])('ふつうのブラウザでは null: %s', (userAgent) => {
    expect(inAppBrowserName(userAgent)).toBeNull()
  })
})

describe('lineShareUrl', () => {
  it('改行・記号・絵文字を、そのまま渡せる形にする', () => {
    const text = '【日程調整】練習 & 🎸\n1/11(月) 19:00\nhttps://example.com/polls/1?a=1#b'
    expect(new URL(lineShareUrl(text)).searchParams.get('text')).toBe(text)
  })

  it('壊れた文字（絵文字の片割れ）が混ざっても、止まらない', () => {
    expect(() => lineShareUrl('練習\ud83d')).not.toThrow()
  })
})

describe('clipForLine', () => {
  it('200文字までは、そのまま。超えたら途中までにする', () => {
    expect(clipForLine('あ'.repeat(200))).toBe('あ'.repeat(200))
    expect(clipForLine('あ'.repeat(201))).toBe(`${'あ'.repeat(200)}…`)
  })

  it('URL の途中で切れるときは、その URL を外す（開けないリンクを送らない）', () => {
    const url = 'https://maps.example.com/abcdefghij'
    expect(clipForLine(`${'あ'.repeat(190)} ${url}`)).toBe(`${'あ'.repeat(190)} …`)
    // ちょうど URL の終わりで切れるときは、残す
    expect(clipForLine(`${'あ'.repeat(200 - url.length)}${url}\nつづき`)).toBe(`${'あ'.repeat(200 - url.length)}${url}…`)
  })
})
