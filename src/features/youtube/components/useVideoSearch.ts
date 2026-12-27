'use client'

import { useEffect, useRef, useState } from 'react'
import { searchVideo, type VideoSearchResult } from '../search.client'

/**
 * 曲名から動画を探し、見つかったら URL の欄に入れる。
 * 続けて探したときは、最後の分だけを使う。曲名が変わったら stop、URL が変わったら clear を呼ぶ（前の曲の動画が、あとから入らない）
 * @param setUrl URL の欄に入れる
 */
export function useVideoSearch(setUrl: (url: string) => void) {
  const [searching, setSearching] = useState(false)
  const [result, setResult] = useState<VideoSearchResult | null>(null)
  const asking = useRef<AbortController | null>(null)
  useEffect(() => () => asking.current?.abort(), [])

  /** 探すのをやめる。入れ終わった動画の名前は残す（曲名を打ち直したときに、どの動画が付いているか分かる） */
  function stop() {
    asking.current?.abort()
    setSearching(false)
    setResult((shown) => (shown && 'videos' in shown ? shown : null))
  }

  function clear() {
    stop()
    setResult(null)
  }

  async function find(query: string) {
    clear()
    const { signal } = (asking.current = new AbortController())
    setSearching(true)
    const found = await searchVideo(query, signal)
    if (signal.aborted) return
    setSearching(false)
    setResult(found)
    if ('videos' in found) setUrl(found.videos[0].url)
  }

  return { searching, result, find, stop, clear, choose: setUrl }
}
