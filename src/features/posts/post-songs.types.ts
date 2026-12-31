// 動画に付けた曲の型。
import type { VideoInfo } from '@/features/media/media.types'
import type { OwnSongs } from '@/features/schedule/schedule.types'

/** 動画に付けた曲。どの動画の、どこから始まるか */
export type VideoSong = {
  videoUrl: string
  title: string
  /** 動画の中で、曲が始まる位置（秒） */
  start: number
}

/** 報告の動画1本。youtubeId があれば YouTube、無ければサイトに保存した動画 */
export type PlayableVideo = { url: string; label: string } & ({ youtubeId: string; info: null } | { youtubeId: null; info: VideoInfo })

/** 動画に付けられる曲と、その曲のあるライブ */
export type SongChoices = { eventId: string; eventTitle: string; eventDate: Date; titles: string[] }

type OwnSong = OwnSongs['songs'][number]

/** 担当した曲の入った動画。songs は、動画の中の順 */
export type OwnVideo = { video: PlayableVideo; songs: (OwnSong & { start: number })[]; post: { id: string; title: string } }

/** ライブごとの、担当した曲と、その日の写真 */
export type Performance = {
  event: OwnSongs['event']
  videos: OwnVideo[]
  /** 担当した曲のうち、動画に付いていないもの */
  others: OwnSong[]
  /** このライブの活動報告。無ければ null */
  report: { id: string; images: string[] } | null
}
