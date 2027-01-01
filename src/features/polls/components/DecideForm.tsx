'use client'

import { useEffect, useRef, useState } from 'react'
import { EMPTY_FORM_STATE, type FormAction } from '@/lib/form-state'
import { CancelLink } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { AfterPartyChoice } from '@/features/schedule/components/AfterPartyChoice'
import { PlaceInput, type PlaceHandle } from '@/features/schedule/components/PlaceInput'
import type { PastPlace, ScheduleKind } from '@/features/schedule/schedule.types'
import { StudioPicker } from '@/features/studios/components/StudioPicker'
import { isSameStudio, mapUrlOf } from '@/features/studios/studios.logic'
import type { Studio, WantedTime } from '@/features/studios/studios.types'
import { asksBooking, BOOKING_CHOICES, BOOKING_LABEL } from '../booking.logic'

type Props = {
  action: FormAction
  pollId: string
  /** この画面を開いたときの版 */
  version: string
  options: {
    id: string
    /** ○△× の人数 */
    counts: string
    /** `2月7日(日) 13:00〜17:00` */
    period: string
    /** 過ぎた日か。スタジオの空きも、予約のことも出さない */
    isPast: boolean
    /** スタジオの空きを調べる時間 */
    wanted: WantedTime
  }[]
  /** null なら、どれも選ばずに出す */
  defaultOptionId: string | null
  defaultKind: ScheduleKind
  defaultTitle: string
  defaultLocation: string
  defaultLocationUrl: string
  defaultAfterParty: boolean | null
  /** 前に使った場所 */
  places: PastPlace[]
  /** いつも出すスタジオ */
  studios: Studio[]
}

/** 日程を確定するフォーム。日時を選び、題名と場所を確かめてから作る */
export function DecideForm({ action, pollId, version, options, defaultOptionId, defaultKind, defaultTitle, defaultLocation, defaultLocationUrl, defaultAfterParty, places, studios }: Props) {
  const [state, form] = useFormAction(action, EMPTY_FORM_STATE)
  const [picked, setPicked] = useState({ optionId: defaultOptionId, kind: defaultKind })
  const [placeName, setPlaceName] = useState(defaultLocation)
  const [ready, setReady] = useState(false)
  const place = useRef<PlaceHandle>(null)
  const { ref } = form
  // 遅い回線では、画面の準備が終わる前に選べる。React はそれを取り込まないので、最初に1度だけ読む
  useEffect(() => {
    const data = new FormData(ref.current!)
    setPicked({ optionId: data.get('optionId') as string | null, kind: data.get('kind') as ScheduleKind })
    setPlaceName(String(data.get('location')))
    setReady(true)
  }, [ref])
  const option = options.find(({ id }) => id === picked.optionId)
  /** 前に付けた地図の URL */
  const mapOf = (name: string) => mapUrlOf([{ name: defaultLocation, url: defaultLocationUrl }, ...places], name)
  // ライブの会場はスタジオではない
  const wanted = picked.kind === 'activity' && option && !option.isPast ? option.wanted : null
  // 日時を選ぶ前は、過ぎた日かどうかが分からないので出しておく
  const booking = asksBooking({ kind: picked.kind, location: placeName, isPast: option?.isPast ?? false })
  return (
    <form {...form} onKeyDown={ignoreEnter}>
      <FormError message={state.error} />
      <input type="hidden" name="baseVersion" value={version} />
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              日時<span className="required">必須</span>
            </th>
            <td>
              {options.map((option) => (
                <label key={option.id} className="check">
                  <input data-pinned type="radio" name="optionId" value={option.id} data-past={option.isPast || undefined} defaultChecked={option.id === defaultOptionId} onChange={() => setPicked((current) => ({ ...current, optionId: option.id }))} required />
                  <span>
                    <span className="no-break">{option.period}</span>　<span className="no-break">{option.counts}</span>
                  </span>
                </label>
              ))}
            </td>
          </tr>
          <tr>
            <th scope="row">種類</th>
            <td>
              <div role="radiogroup" aria-label="種類" style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
                <label className="check">
                  <input type="radio" name="kind" value="activity" defaultChecked={defaultKind === 'activity'} onChange={() => setPicked((current) => ({ ...current, kind: 'activity' }))} />
                  <span>練習</span>
                </label>
                <label className="check">
                  <input type="radio" name="kind" value="event" defaultChecked={defaultKind === 'event'} onChange={() => setPicked((current) => ({ ...current, kind: 'event' }))} />
                  <span>ライブ</span>
                </label>
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="decide-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input id="decide-title" name="title" type="text" required maxLength={100} defaultValue={defaultTitle} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="decide-location">場所</label>
            </th>
            <td>
              <PlaceInput
                ref={place}
                id="decide-location"
                defaultValue={defaultLocation}
                placeholder=" "
                places={wanted ? places.filter(({ name }) => !studios.some((studio) => isSameStudio(name, studio))) : places}
                map={{ defaultUrl: defaultLocationUrl, shown: false }}
                onName={setPlaceName}
              />
              <span className="hint">あとで変更できます。</span>
              <StudioPicker usual={studios} wanted={wanted} wantedLabel={option?.period ?? ''} place={placeName} onChoose={(name) => place.current?.pick({ name, url: mapOf(name) })} />
            </td>
          </tr>
          {/*
            種類や場所を変えて戻したときも、選んだものが残るように、消さずに隠す。
            画面の準備の前は、打った場所が分からないので、出すかどうかを CSS が決める
          */}
          <tr hidden={ready && !booking} className={ready || booking ? undefined : 'booking-early'}>
            <th scope="row">
              {BOOKING_LABEL}
              <span className="required">必須</span>
            </th>
            <td>
              <div role="radiogroup" aria-label={BOOKING_LABEL} style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
                {BOOKING_CHOICES.map(({ value, label }) => (
                  <label key={value} className="check">
                    <input type="radio" name="booking" value={value} required={booking} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row">懇親会</th>
            <td>
              <AfterPartyChoice defaultValue={defaultAfterParty} />
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        {/* 画面の準備の前は、選んだ日を読めていないので、日付を出さずに聞く */}
        <SubmitButton className="btn btn-primary" pendingLabel="作成中…" confirm={{ text: `${ready && option ? `${option.period} に` : 'この日程に'}決めますか？\nメンバーにお知らせメールが届きます。`, yes: '決める' }}>
          この日程に決める
        </SubmitButton>
        <CancelLink href={`/polls/${pollId}`} />
      </div>
    </form>
  )
}
