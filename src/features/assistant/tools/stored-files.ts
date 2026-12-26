// 会話の中で選んだ写真と動画が、まだ保存先にあるかを確かめる。
// 会話は URL を覚え続けるので、報告を消したり写真を外したりして実物が消えたあとでも、AI は同じ名前で指定できてしまう。
import { ValidationError } from '@/lib/errors'
import { findMissingMedia } from '@/features/media/media.service'
import { extractYouTubeId } from '@/features/posts/posts.logic'
import { pickSiteVideos } from '@/features/youtube/youtube.service'
import { fileLabels } from '../assistant.files'
import type { ChatFile } from '../assistant.types'

/** @param urls 会話の中で選んだもののうち、これから使うもの */
export async function assertStored(files: ChatFile[], urls: string[]): Promise<void> {
  const youtube = new Map(urls.flatMap((url) => [extractYouTubeId(url)].flatMap((id) => (id ? [[url, id] as const] : []))))
  const [missing, known] = await Promise.all([findMissingMedia(urls.filter((url) => !youtube.has(url))), pickSiteVideos([...youtube.values()])])
  const gone = new Set([...missing, ...[...youtube].flatMap(([url, id]) => (known.has(id) ? [] : [url]))])
  if (gone.size === 0) return
  const names = fileLabels(files).filter((_, index) => gone.has(files[index].url))
  throw new ValidationError(`${names.join('・')}は、もう保存先にありません（報告を消したか、外したため）。選び直すように、利用者に頼んでください`)
}
