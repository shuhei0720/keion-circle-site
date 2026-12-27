import type { VideoSearchResult } from '../search.client'
import { FoundVideos } from './FoundVideos'

/** 欄が並ぶと画面に収まらないので、画面の下に隠れていたら見える所まで動かす */
const reveal = (line: HTMLElement | null) => line?.scrollIntoView({ block: 'nearest' })

/**
 * 動画の検索の結果。見つかったら、入れた動画の題名と、替える欄。見つからなかったら、その知らせ
 * @param onChoose ほかの動画に替えたとき
 */
export function VideoSearchNotice({ result, onChoose }: { result: VideoSearchResult; onChoose: (url: string) => void }) {
  if ('videos' in result) return <FoundVideos videos={result.videos} onChoose={onChoose} />
  return (
    <p ref={reveal} className="note-error" role="alert">
      {'error' in result ? (
        result.error
      ) : (
        // ここで検索のページを開こうとすると、押してから時間がたっているので、iPhone に止められる。押してもらう
        <>
          自動では探せませんでした。
          <a href={result.searchPage} target="_blank" rel="noopener noreferrer">
            YouTube の検索結果
          </a>
          から URL を貼ってください。
        </>
      )}
    </p>
  )
}
