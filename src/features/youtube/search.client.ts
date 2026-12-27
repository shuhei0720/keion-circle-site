// 曲名から YouTube の動画を探す（画面側）。

export type VideoSearchResult =
  | { url: string }
  /** 自動では探せなかったとき。YouTube の検索のページ */
  | { searchPage: string }
  | { error: string }

export async function searchVideo(title: string): Promise<VideoSearchResult> {
  if (!title.trim()) return { error: '先に曲名を入力してください。' }
  try {
    const response = await fetch(`/api/youtube/search?q=${encodeURIComponent(title)}`)
    const data = (await response.json().catch(() => null)) as { url?: string; isSearchUrl?: boolean; error?: string } | null
    if (!response.ok || !data?.url) return { error: data?.error ?? '動画が見つかりませんでした。' }
    return data.isSearchUrl ? { searchPage: data.url } : { url: data.url }
  } catch {
    return { error: '検索できませんでした。通信状態を確認してください。' }
  }
}
