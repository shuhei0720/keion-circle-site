'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { tell } from '@/components/ask'
import { keepPageOnFailure } from '@/components/keepPageOnFailure'
import { fetchOpenings } from '../openings.client'
import { setUsualStudioAction } from '../studios.actions'
import { isSameStudio, nearestStation, searchStudios } from '../studios.logic'
import type { Opening, Studio, WantedTime } from '../studios.types'
import { StudioCard } from './StudioCard'

type Props = {
  /** いつもの店 */
  usual: Studio[]
  /** null なら何も出さない（ライブを選んでいるときなど）。付けた印と読んだ空きは、出し直しても残る */
  wanted: WantedTime | null
  /** `2月7日(日) 13:00〜17:00` */
  wantedLabel: string
  /** 場所の欄に入っている名前 */
  place: string
  onChoose: (name: string) => void
}

/** 探した店を、はじめに出す数。1店ごとに予約サイトを読む */
const FIRST_FOUND = 4
const TYPING_MS = 600
/** 読んだ空きを使い回す時間。サーバーの側（openings.service.ts）とそろえる */
const KEEP_MS = 10 * 60 * 1000

/** 選んだ日時に空いているスタジオを見て、場所に入れる。ほかの店も探せる */
export function StudioPicker({ usual, wanted, wantedLabel, place, onChoose }: Props) {
  // 印を付けても、開いている間は並びを変えない（押した所が動いてしまう）
  const [pinned, setPinned] = useState(() => new Set(usual.map(({ id }) => id)))
  const [saving, startSaving] = useTransition()
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const read = useRef(new Map<string, { at: number; openings: Promise<Opening[] | null> }>())
  // 店に電話して戻ってきたときなど。古くなった分だけ読み直す
  const [returns, setReturns] = useState(0)
  useEffect(() => {
    const onReturn = () => document.visibilityState === 'visible' && setReturns((count) => count + 1)
    document.addEventListener('visibilitychange', onReturn)
    return () => document.removeEventListener('visibilitychange', onReturn)
  }, [])

  const load = useCallback((studioId: string, day: string) => {
    const key = `${studioId}/${day}`
    const known = read.current.get(key)
    if (known && Date.now() - known.at < KEEP_MS) return known.openings
    const reading = fetchOpenings(studioId, day).then((openings) => {
      // 読めなかった分は覚えない。日時を選び直したときに、もう一度読む
      if (!openings) read.current.delete(key)
      return openings
    })
    read.current.set(key, { at: Date.now(), openings: reading })
    return reading
  }, [])

  if (!wanted) return null
  const found = searchStudios(query)
  const shown = all ? found : found.slice(0, FIRST_FOUND)

  const pin = (studioId: string, on: boolean) =>
    startSaving(() =>
      keepPageOnFailure(async () => {
        const { error } = await setUsualStudioAction(studioId, on)
        if (error) return void tell(error)
        setPinned((current) => new Set(on ? [...current, studioId] : [...current].filter((id) => id !== studioId)))
      }),
    )

  // 同じ日のほかの時間に選び直したときも、聞き直す
  const again = `${returns}/${wanted.from}/${wanted.to}`
  const card = (studio: Studio) => ({ studio, wanted, load, again, chosen: isSameStudio(place, studio), onChoose: () => onChoose(studio.name) })
  return (
    <div className="studios">
      <p className="studios-title">{wantedLabel} の空き</p>
      <span className="hint">ここでは予約できません。電話か予約ページで取ってください。</span>
      {usual.length > 0 && (
        <ul className="studio-list" aria-label="いつもの店">
          {usual.map((studio) => (
            <StudioCard key={studio.id} {...card(studio)} />
          ))}
        </ul>
      )}
      <label htmlFor="studio-search" className="studios-search">
        ほかの店を探す
      </label>
      <input
        id="studio-search"
        type="search"
        autoComplete="off"
        maxLength={40}
        placeholder="駅名か店の名前"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setAll(false)
        }}
      />
      <p className="hint" aria-live="polite">
        {query.trim() && (found.length > 0 ? `${found.length}店` : '見つかりません。場所の欄に、店の名前を書いてください。')}
      </p>
      {shown.length > 0 && (
        <ul className="studio-list" aria-label="探した店">
          {shown.map((studio) => {
            const near = nearestStation(studio, query)
            return (
              <StudioCard key={studio.id} {...card(studio)} delayMs={TYPING_MS} again={`${again}/${query}`} note={near ? `${near.station}駅${near.minutes === null ? '' : `から${near.minutes}分`}` : undefined}>
                <label className="studio-pin">
                  <input type="checkbox" checked={pinned.has(studio.id)} disabled={saving} onChange={(event) => pin(studio.id, event.target.checked)} /> 次からも上に出す
                </label>
              </StudioCard>
            )
          })}
        </ul>
      )}
      {found.length > shown.length && (
        <button type="button" className="btn btn-small" onClick={() => setAll(true)}>
          ほか{found.length - shown.length}店も出す
        </button>
      )}
    </div>
  )
}
