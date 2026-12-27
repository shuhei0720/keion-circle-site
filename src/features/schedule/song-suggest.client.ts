// 曲名の候補を聞く（画面側）。
import type { SongSuggestion } from './song-suggest.logic'

/** 聞けなかったときは空（手で入力できるので、知らせない） */
export async function fetchSuggestions(query: string, signal: AbortSignal): Promise<SongSuggestion[]> {
  try {
    const response = await fetch(`/api/songs/suggest?q=${encodeURIComponent(query)}`, { signal })
    if (!response.ok) return []
    return ((await response.json()) as { songs: SongSuggestion[] }).songs
  } catch {
    return []
  }
}
