/** 空きを読む予約サイト */
export type StudioSite = 'studiol' | '246'

export type Studio = {
  id: string
  site: StudioSite
  /** 予約サイトでの店の番号 */
  no: string
  name: string
  tel: string | null
  near: { station: string; minutes: number | null }[]
  skipRooms?: number[]
}

/**
 * 空き。`from` に始めれば、同じ部屋を `to` まで使える。どちらも、その日の0時からの分（翌日の1時は 25 * 60）。
 * `ends` は、予約できる終わりが1時間ごとに並んでいないとき（1時間か3時間だけ、など）の一覧
 */
export type Opening = { from: number; to: number; ends?: readonly number[] }

/** 使いたい時間。分の数え方は Opening と同じ */
export type WantedTime = { day: string; from: number; to: number }
