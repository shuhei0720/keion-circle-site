// YouTube に置いた動画の型。
import type { LongUploads } from '@/lib/youtube-api'

/** 動画を上げる先のチャンネル */
export type ConnectionInfo = {
  channelTitle: string
  connectedAt: Date
  /** 鍵が使えなくなっている（つなぎ直しが要る） */
  expired: boolean
}

/** 曲名で見つかった、YouTube の動画 */
export type FoundVideo = { url: string; title: string; channel: string }

/** 動画の状態。blocked・failed には、利用者に見せる理由が付く */
export type VideoCondition = { state: 'ready' | 'processing' | 'missing' | 'other-channel' | 'unknown' } | { state: 'blocked' | 'failed'; reason: string }

/** 動画の管理に出す1本 */
export type ManagedVideo = {
  id: string
  title: string
  createdAt: Date
  /** 長さ（秒）。分からなければ null */
  duration: number | null
  condition: VideoCondition
  /** サイトの保存先から移した動画の、元の URL。元の動画が無ければ null */
  sourceUrl: string | null
  /** サムネ用の写真を取ってあるか */
  hasPhotos: boolean
  /** YouTube にサムネを付けてあるか */
  hasThumbnail: boolean
}

/** 保存先から移した動画の記録 */
export type MovedVideo = { id: string; channelId: string; sourceUrl: string; createdAt: Date }

/** 移した動画の進み具合。waiting: 報告が入れ替わるのを待っている。kept: 再生できないので、報告は元の動画のまま。switched: 入れ替わった（元の動画を消せる）。broken: 入れ替わったあとで再生できなくなった（元の動画に戻す） */
export type MoveStage = 'waiting' | 'kept' | 'switched' | 'broken'

/** 保存先から YouTube へ、どこまで送ったか。gone は、送信用 URL の期限切れ（はじめから送り直す） */
export type MoveStep = { state: 'sending'; uploadUrl: string; sent: number; size: number } | { state: 'gone' } | { state: 'done' }

export type VideoOverview = {
  connection: (ConnectionInfo & { channelId: string }) | null
  /** 15分を超える動画を上げられるか。YouTube に聞けなかったときは allowed */
  longUploads: LongUploads
  videos: ManagedVideo[]
  /** YouTube に聞けなかった理由。聞けたら null */
  problem: string | null
}
