// 活動報告の型。
import type { FormState } from '@/lib/form-state'
import type { PersonRef } from '@/features/members/members.types'
import type { ScheduleKind } from '@/features/schedule/schedule.types'
import type { ManagedVideo, MoveStage } from '@/features/youtube/youtube.types'

export type PostStatus = 'draft' | 'published'

/** 一覧に出す1件 */
export type PostSummary = {
  id: string
  title: string
  content: string
  createdAt: Date
  status: PostStatus
  author: PersonRef
  images: string[]
  videoUrls: string[]
  youtubeUrls: string[]
  likeCount: number
  commentCount: number
}

/** 下書きの一覧に出す1件と、最後に保存した時刻、もとの予定（予定から書きはじめた下書きでなければ null） */
export type DraftSummary = PostSummary & { savedAt: Date; source: PostSource | null }

/** 一覧に出す1件と、動画の静止画（写真が無い報告だけ。写真があれば写真を見せる）と、見ている人がいいねしたか（ログインしていなければ null） */
export type PostListItem = PostSummary & { posterUrls: string[]; likedByViewer: boolean | null }

export type PostComment = {
  id: string
  content: string
  createdAt: Date
  user: PersonRef
}

/** 報告のもとになった予定 */
export type PostSource = { kind: ScheduleKind; id: string }

/** 個別ページに出す内容 */
export type PostDetail = PostSummary & {
  /** 最後に保存された時点を表す値。編集中にほかの人が更新したことに気づくために使う */
  version: string
  participants: PersonRef[]
  likedByViewer: boolean
  comments: PostComment[]
  source: PostSource | null
}

/** 作成・編集フォームの入力 */
export type PostInput = {
  title: string
  content: string
  youtubeUrls: string[]
  videoUrls: string[]
  images: string[]
  participantIds: string[]
  status: PostStatus
  source: PostSource | null
}

/** 前後の活動報告。無ければ null */
export type PostNeighbors = { older: { id: string; title: string } | null; newer: { id: string; title: string } | null }

/** 軽くしたほうがよい動画と、それが付いている報告 */
export type PostVideo = {
  url: string
  /** 大きさ（バイト）。調べられなければ null */
  bytes: number | null
  postId: string
  postTitle: string
  postDate: Date
  /** 報告の中で何本目か */
  number: number
}

/** 保存先から YouTube へ移せる動画と、それが付いている報告 */
export type MovableVideo = Omit<PostVideo, 'bytes'>

/** YouTube の動画が付いた報告 */
export type PostWithYouTube = { id: string; title: string; status: string; createdAt: Date; youtubeUrls: string[]; source: PostSource | null }

/** YouTube に上げた動画と、付いている報告（どの報告にも付いていなければ null） */
export type YouTubeVideo = ManagedVideo & {
  /** number は、報告の YouTube の動画の中で何本目か */
  post: { id: string; title: string; date: Date; number: number; published: boolean } | null
  /** 保存先から移した動画で、まだ元の動画を使っている報告 */
  replaces: { id: string; title: string } | null
  /** 保存先から移した動画の進み具合。移した動画でなければ null */
  move: MoveStage | null
}

/** サムネの写真を選び直した結果。later は、写真は変えたが、YouTube の上限で、付けるのは毎日の処理に回したとき */
export type ThumbnailState = FormState & { later?: boolean }

export type MonthCount = { month: string; count: number }
