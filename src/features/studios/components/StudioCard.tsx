'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { bookingUrl, canTell, hourMarks, studioStatus } from '../studios.logic'
import type { Opening, Studio, WantedTime } from '../studios.types'

type Props = {
  studio: Studio
  wanted: WantedTime
  /** 店の名前の下に出す言葉（駅からの距離） */
  note?: string
  chosen: boolean
  onChoose: () => void
  /** 空きを読む。同じ店の同じ日は、2回目から覚えたものを返す */
  load: (studioId: string, day: string) => Promise<Opening[] | null>
  /** 読み始めるまで待つ時間。打っている途中の店は読まない */
  delayMs?: number
  /** 変わるたびに、待ち直して聞き直す */
  again: string
  children?: ReactNode
}

/** 読んでいる間の印。場所を先に取って、出たときに下が動かないようにする */
const WAITING = { tone: 'no', label: '確認中' } as const
const FAILED = { tone: 'no', label: '不明' } as const

/** 1店分の、選んだ時間の空きと連絡先 */
export function StudioCard({ studio, wanted, note, chosen, onChoose, load, delayMs = 0, again, children }: Props) {
  const [found, setFound] = useState<{ day: string; openings: Opening[] | null } | null>(null)
  const known = canTell(studio, wanted)
  useEffect(() => {
    if (!known) return
    let live = true
    const timer = setTimeout(() => {
      void load(studio.id, wanted.day).then((openings) => live && setFound({ day: wanted.day, openings }))
    }, delayMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [studio.id, wanted.day, known, load, delayMs, again])

  const waiting = known && found?.day !== wanted.day
  const openings = known && found?.day === wanted.day ? found.openings : null
  const status = waiting ? WAITING : openings ? studioStatus(openings, wanted) : FAILED
  return (
    <li className="studio" aria-label={studio.name}>
      <div className="studio-head">
        <span>
          <strong>{studio.name}</strong>
          {note && <small>{note}</small>}
        </span>
        <span className={`studio-status is-${status.tone}`} aria-live="polite">
          {status.label}
        </span>
      </div>
      {/* 受付前か満室の日は、見分けられないので × を並べない */}
      {(waiting || (openings && openings.length > 0)) && (
        <ol className="studio-hours" aria-label="1時間ごとの空き">
          {hourMarks(studio, openings ?? [], wanted).map((hour) => (
            <li key={hour.label} className={[hour.wanted && 'is-wanted', !waiting && (hour.open ? 'is-open' : 'is-closed')].filter(Boolean).join(' ')}>
              <span>{hour.label}</span>
              <b>{waiting ? '…' : hour.open ? '○' : '×'}</b>
            </li>
          ))}
        </ol>
      )}
      {!waiting && !openings && <p className="hint">空きを読めませんでした。電話か予約ページで確かめてください。</p>}
      <div className="studio-actions">
        <button type="button" className={`btn btn-small${chosen ? ' btn-primary' : ''}`} aria-pressed={chosen} onClick={chosen ? undefined : onChoose}>
          {chosen ? 'ここにした' : 'ここにする'}
        </button>
        {studio.tel && (
          <a className="btn btn-small" href={`tel:${studio.tel.replaceAll('-', '')}`} aria-label={`${studio.name}に電話する（${studio.tel}）`}>
            <span aria-hidden="true">📞</span> <span className="studio-tel-word">電話</span>
            <span className="studio-tel">{studio.tel}</span>
          </a>
        )}
        <a className="btn btn-small" href={bookingUrl(studio, wanted.day)} target="_blank" rel="noopener noreferrer" aria-label={`${studio.name}の予約ページ`}>
          予約ページ
        </a>
      </div>
      {children}
    </li>
  )
}
