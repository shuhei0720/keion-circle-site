import type { VideoSearchResult } from '../search.client'

/** 動画が見つからなかったときの知らせ */
export function VideoSearchNotice({ result }: { result: VideoSearchResult }) {
  if ('error' in result) return result.error
  if ('url' in result) return null
  // ここで検索のページを開こうとすると、押してから時間がたっているので、iPhone に止められる。押してもらう
  return (
    <>
      自動では探せませんでした。
      <a href={result.searchPage} target="_blank" rel="noopener noreferrer">
        YouTube の検索結果
      </a>
      から URL を貼ってください。
    </>
  )
}
