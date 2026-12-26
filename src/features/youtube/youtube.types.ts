// YouTube に置いた動画の型。

/** 動画を上げる先のチャンネル */
export type ConnectionInfo = {
  channelTitle: string
  connectedAt: Date
  /** 鍵が使えなくなっている（つなぎ直しが要る） */
  expired: boolean
}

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
}

export type VideoOverview = {
  connection: ConnectionInfo | null
  videos: ManagedVideo[]
  /** YouTube に聞けなかった理由。聞けたら null */
  problem: string | null
}
