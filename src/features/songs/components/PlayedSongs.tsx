'use client'

import Link from 'next/link'
import { useLayoutEffect, useRef, useState } from 'react'
import { formatWallClock } from '@/lib/wallclock'
import { PartLabel } from '@/features/schedule/components/PartLabel'
import { filterPlayedSongs } from '@/features/schedule/event-songs.logic'
import { schedulePath, songLinkLabel } from '@/features/schedule/schedule.logic'
import type { PlayedSong } from '@/features/schedule/schedule.types'

/** 演奏した曲の一覧。曲名・メンバー・ライブで絞り込める */
export function PlayedSongs({ songs }: { songs: PlayedSong[] }) {
  const [query, setQuery] = useState('')
  // 遅い回線では、画面の準備が終わる前に入力できる。React はその値を取り込まないので、最初に1度だけ読む
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => setQuery(input.current!.value), [])
  const found = filterPlayedSongs(songs, query)
  return (
    <>
      <p>
        <input ref={input} type="search" aria-label="演奏した曲を絞り込む" placeholder="曲名・メンバー・ライブ" value={query} onChange={(event) => setQuery(event.target.value)} />
      </p>
      <p className="meta" role="status">
        {found.length}曲
      </p>
      <ul className="line-list played-songs">
        {found.map((song) => (
          <li key={song.title}>
            <p className="row-title">{song.title}</p>
            {(song.times.length > 1 || song.youtubeUrl) && (
              <div className="meta facts">
                {song.times.length > 1 && <span>{song.times.length}回</span>}
                {song.youtubeUrl && (
                  <a href={song.youtubeUrl} target="_blank" rel="noopener noreferrer">
                    {songLinkLabel(song.youtubeUrl)}
                  </a>
                )}
              </div>
            )}
            <ul>
              {song.times.map(({ event, parts }, index) => (
                <li key={index}>
                  {formatWallClock(event.date, 'date')} <Link href={schedulePath('event', event.id)}>{event.title}</Link>
                  {parts.length > 0 && (
                    <div className="meta facts">
                      {parts.map((part, i) => (
                        <span key={i}>
                          <PartLabel {...part} />
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  )
}
