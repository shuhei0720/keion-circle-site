'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { availabilityOf, bookingUrl, canTell, type Availability } from '../studios.logic'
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

/** 読んでいる間の印。3つの時間が入る場所を先に取って、出たときに下が大きく動かないようにする */
const WAITING: Availability = { status: { tone: 'no', label: '確認中' }, times: [], notes: [] }
const FAILED: Availability = { status: { tone: 'no', label: '不明' }, times: [], notes: [] }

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
  const { status, times, notes } = waiting ? WAITING : openings ? availabilityOf(studio, openings, wanted) : FAILED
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
      {waiting && (
        <div className="studio-times" aria-hidden="true">
          <div className="is-wanted">
            <span>…</span>
            <b>…</b>
          </div>
        </div>
      )}
      {times.length > 0 && (
        <ol className="studio-times" aria-label="近い時間の空き">
          {times.map(({ place, label, open }) => (
            <li key={place} className={`is-${place} ${open ? 'is-open' : 'is-closed'}`}>
              <span>{label}</span>
              <b>{open ? '○' : '×'}</b>
            </li>
          ))}
        </ol>
      )}
      {notes.map((note) => (
        <p key={note} className="studio-note">
          {note}
        </p>
      ))}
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
