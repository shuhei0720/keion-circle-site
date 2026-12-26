// LINE などのアプリの中で開かれる画面への対応。Google は、アプリの中の画面からのログインを断る（disallowed_useragent）。

/** LINE で押したときに、いつものブラウザで開かせる印（LINE の公式の指定） */
const OPEN_EXTERNAL = 'openExternalBrowser'

/** LINE に貼る URL。印が無いと LINE の中で開き、Google で登録した人がログインできない */
export function shareUrl(url: string): string {
  const shared = new URL(url)
  shared.searchParams.set(OPEN_EXTERNAL, '1')
  return shared.toString()
}

/** アプリの中の画面なら、そのアプリの名前。ふつうのブラウザなら null */
export function inAppBrowserName(userAgent: string | null): string | null {
  if (!userAgent) return null
  if (/\bLine\//.test(userAgent)) return 'LINE'
  if (/\bInstagram\b/.test(userAgent)) return 'Instagram'
  if (/\bFB(?:AN|AV)\//.test(userAgent)) return 'Facebook'
  return null
}
