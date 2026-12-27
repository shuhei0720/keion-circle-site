// 曲名から YouTube の動画を探す（画面側）。
import type { FoundVideo } from './youtube.types'

/** 返事が来ないまま待たせない。待っている間は、フォームを保存できない */
const TIMEOUT_MS = 10_000

export type VideoSearchResult =
  /** 合いそうな順。1本はある */
  | { videos: FoundVideo[] }
  /** 自動では探せなかったとき。YouTube の検索結果のページ */
  | { searchPage: string }
  | { error: string }

/** @param signal 途中でやめたとき、返り値は使わないこと */
export async function searchVideo(title: string, signal: AbortSignal): Promise<VideoSearchResult> {
  if (!title.trim()) return { error: '先に曲名を入力してください。' }
  const request = new AbortController()
  const cancel = () => request.abort()
  signal.addEventListener('abort', cancel)
  const timer = setTimeout(cancel, TIMEOUT_MS)
  try {
    const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(title)}`, { signal: request.signal })
    const data = (await response.json()) as { videos: FoundVideo[] } | { searchPage: string } | { error: string }
    if ('videos' in data && data.videos.length === 0) return { error: '動画が見つかりませんでした。' }
    return data
  } catch {
    return { error: '検索できませんでした。通信状態を確認してください。' }
  } finally {
    clearTimeout(timer)
  }
}
