// LINE などのアプリの中で開かれる画面への対応。Google は、アプリの中の画面からのログインを断る（disallowed_useragent）。
import { cutText } from './text'

/** LINE で押したときに、いつものブラウザで開かせる印（LINE の公式の指定） */
const OPEN_EXTERNAL = 'openExternalBrowser'

/** LINE に貼る URL。印が無いと LINE の中で開き、Google で登録した人がログインできない */
export function shareUrl(url: string): string {
  const shared = new URL(url)
  shared.searchParams.set(OPEN_EXTERNAL, '1')
  return shared.toString()
}

const LINE_BODY_MAX = 200

/** LINE に渡す文面に入れる、本文や説明。長いものは途中までにする（URL に入れて渡すので、長いと開けないことがある） */
export function clipForLine(body: string): string {
  if (body.length <= LINE_BODY_MAX) return body
  const head = cutText(body, LINE_BODY_MAX)
  // 途中で切れた URL は、押しても開けないので外す
  const cutsUrl = /[!-~]/.test(body[LINE_BODY_MAX])
  return `${cutsUrl ? head.replace(/https?:\/\/[!-~]*$/, '') : head}…`
}

/** 文面を入れて、LINE の「送る相手を選ぶ」画面を開く URL（LINE の公式の指定。パソコン版の LINE では動かない） */
export function lineShareUrl(text: string): string {
  // 絵文字の片割れなど、壊れた文字があると encodeURIComponent が例外を投げ、ページごと開けなくなる
  return `https://line.me/R/share?text=${encodeURIComponent(text.toWellFormed())}`
}

/** アプリの中の画面なら、そのアプリの名前。ふつうのブラウザなら null */
export function inAppBrowserName(userAgent: string | null): string | null {
  if (!userAgent) return null
  if (/\bLine\//.test(userAgent)) return 'LINE'
  if (/\bInstagram\b/.test(userAgent)) return 'Instagram'
  if (/\bFB(?:AN|AV)\//.test(userAgent)) return 'Facebook'
  return null
}
