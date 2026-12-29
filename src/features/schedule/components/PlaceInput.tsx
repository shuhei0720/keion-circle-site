'use client'

import { useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { PastPlace } from '../schedule.types'

/** 欄の外から場所を入れる（スタジオの「ここにする」） */
export type PlaceHandle = { pick: (place: PastPlace) => void }

type Props = {
  id: string
  defaultValue: string
  placeholder?: string
  /** 前に使った場所（新しい順） */
  places: PastPlace[]
  /** 地図の URL の欄。shown なら手でも入れられる */
  map: { defaultUrl: string; shown: boolean }
  /** 場所の名前が変わったとき */
  onName?: (name: string) => void
  ref?: Ref<PlaceHandle>
}

/** 場所の欄。前に使った場所を押すと、場所と地図の URL が入る。打ち直すと、前の場所の地図は消える */
export function PlaceInput({ id, defaultValue, placeholder, places, map, onName, ref }: Props) {
  const name = useRef<HTMLInputElement>(null)
  const shownUrl = useRef<HTMLInputElement>(null)
  // 見えている欄では、ボタンで入れた URL だけを消す（手で貼った URL は、本人が直せる）
  const picked = useRef('')
  // 見えない欄は、入力エラーのあとも残るように、画面の状態として持つ
  const [hiddenUrl, setHiddenUrl] = useState(map.defaultUrl)

  function pick(place: PastPlace) {
    if (name.current) name.current.value = place.name
    if (shownUrl.current) shownUrl.current.value = place.url
    picked.current = place.url
    setHiddenUrl(place.url)
    onName?.(place.name)
  }
  useImperativeHandle(ref, () => ({ pick }))

  function retype(value: string) {
    const text = value.trim()
    onName?.(text)
    if (picked.current && shownUrl.current?.value === picked.current) shownUrl.current.value = ''
    setHiddenUrl(text === defaultValue.trim() ? map.defaultUrl : (places.find((place) => place.name === text)?.url ?? ''))
  }
  // 遅い回線では、画面の準備が終わる前に打ち直せる。React はそれを取り込まないので、最初に1度だけ読む
  const readTyped = useEffectEvent(() => {
    const { value } = name.current!
    if (value !== defaultValue) retype(value)
  })
  useLayoutEffect(() => readTyped(), [])

  return (
    <>
      <input ref={name} id={id} name="location" type="text" maxLength={100} defaultValue={defaultValue} placeholder={placeholder} onChange={(event) => retype(event.target.value)} />
      {places.length > 0 && (
        <div className="past-choices" role="group" aria-label="前に使った場所">
          {places.map((place) => (
            <button key={place.name} type="button" className="btn btn-small" onClick={() => pick(place)}>
              {place.name}
            </button>
          ))}
        </div>
      )}
      {map.shown ? (
        <>
          <label htmlFor={`${id}-url`} className="hint" style={{ marginTop: 6 }}>
            地図の URL（空欄なら場所の名前で Google マップにリンクします）
          </label>
          <input ref={shownUrl} id={`${id}-url`} name="locationUrl" type="url" defaultValue={map.defaultUrl} />
        </>
      ) : (
        <input name="locationUrl" type="hidden" value={hiddenUrl} />
      )}
    </>
  )
}
