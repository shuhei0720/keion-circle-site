// 活動報告に関するユースケース（手順と認可）。
import { UpdatedSinceOpenedError, NotFoundError, ValidationError } from '@/lib/errors'
import { assertAdmin, assertOwnerOrAdmin } from '@/lib/authorize'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { imagePublicBase, videoPublicBase } from '@/lib/storage-urls'
import { cutText } from '@/lib/text'
import { keepExistingUserIds } from '@/features/members/members.service'
import { listNextLiveSongs } from '@/features/schedule/event-songs.service'
import { findExistingSchedules, getSchedule, listScheduleWords, scheduleKey } from '@/features/schedule/schedule.service'
import type { ScheduleKind, ScheduleWords } from '@/features/schedule/schedule.types'
import { listVideoInfos, removePostImages, removeVideos } from '@/features/media/media.service'
import { thumbnailUrl } from '@/features/youtube/youtube.logic'
import { findMoves } from '@/features/youtube/youtube-move.service'
import { removeSiteVideos, syncVideoTexts } from '@/features/youtube/youtube.service'
import { buildReportDraft, type ReportParts } from './report-template.logic'
import { searchPosts, type PostHit } from './post-search'
import { syncPostThumbnails } from './post-thumbnails.service'
import { monthRange, parsePostInput, splitMediaByStore, youtubeIds } from './posts.logic'
import {
  addLike,
  countPostsByMonth,
  createPost,
  createPostComment,
  deletePost,
  deletePostComment,
  filterUnusedMedia,
  filterUnusedYouTubeIds,
  findDraftPosts,
  findLikedPostIds,
  findNeighborPosts,
  findPostComment,
  findPostDetail,
  findPostForEdit,
  findPostsOfMember,
  findPostsToSearch,
  findPublishedPosts,
  postStatus,
  removeLike,
  updatePost,
} from './posts.repository'
import type { DraftSummary, MonthCount, PostDetail, PostListItem, PostNeighbors, PostSource, PostSummary } from './posts.types'

const POSTS_PER_PAGE = 8
/** 探した結果に出す数 */
export const SEARCH_HITS = 50
/** 探すことばの長さ */
export const SEARCH_LENGTH = 100

type RawPostInput = Parameters<typeof parsePostInput>[0]

/** 公開済みの活動報告（未ログインでも見られる） */
export async function listPosts(options: { month?: string | null; page?: number; perPage?: number } = {}): Promise<{ items: PostSummary[]; total: number; page: number; pages: number }> {
  const perPage = options.perPage ?? POSTS_PER_PAGE
  // 大きすぎる番号は、データベースが受け付けない
  const page = Number.isInteger(options.page) && options.page! > 0 ? Math.min(options.page!, 10_000) : 1
  const { items, total } = await findPublishedPosts({ range: monthRange(options.month), skip: (page - 1) * perPage, take: perPage })
  return { items, total, page, pages: Math.max(1, Math.ceil(total / perPage)) }
}

/** 一覧の画面に出す活動報告。写真の無い報告には、動画の静止画を付ける */
export async function listPostEntries(viewer: Actor | null, options: Parameters<typeof listPosts>[0] = {}): Promise<{ items: PostListItem[]; total: number; page: number; pages: number }> {
  const result = await listPosts(options)
  const [videos, liked] = await Promise.all([
    listVideoInfos(result.items.flatMap((post) => (post.images.length === 0 ? post.videoUrls : []))),
    viewer ? findLikedPostIds(viewer.id, result.items.map((post) => post.id)) : null,
  ])
  const posters = new Map(videos.map((video) => [video.url, video.posterUrl]))
  return {
    ...result,
    items: result.items.map((post) => ({
      ...post,
      likedByViewer: liked && liked.has(post.id),
      posterUrls:
        post.images.length > 0
          ? []
          : [...youtubeIds(post.youtubeUrls).map(thumbnailUrl), ...post.videoUrls.map((url) => posters.get(url)).filter((url): url is string => Boolean(url))],
    })),
  }
}

/**
 * 公開済みの活動報告を、ことばで探す（新しい順）。
 * もとの予定に書いてあること（題名・場所・課題曲）でも探すのは、ログインしている人だけ（予定はメンバーにしか見せないため）
 */
export async function searchPublishedPosts(viewer: Actor | null, query: string): Promise<{ hits: PostHit[]; total: number }> {
  const posts = await findPostsToSearch()
  const words = viewer ? await listScheduleWords(viewer, posts.flatMap(({ source }) => (source ? [source] : []))) : new Map<string, ScheduleWords>()
  return searchPosts(
    posts.map(({ people, source, ...post }) => {
      const schedule = source && words.get(scheduleKey(source))
      return { ...post, people: people.flatMap(({ name }) => (name ? [name] : [])), schedules: schedule ? [schedule.title] : [], places: schedule?.location ? [schedule.location] : [], songs: schedule?.songs ?? [] }
    }),
    cutText(query, SEARCH_LENGTH),
    SEARCH_HITS
  )
}

export function listPostMonths(): Promise<MonthCount[]> {
  return countPostsByMonth()
}

/** 下書きの一覧（管理者だけ） */
export async function listDrafts(actor: Actor): Promise<DraftSummary[]> {
  assertAdmin(actor)
  const drafts = await findDraftPosts()
  // 元の予定が削除されていたら、もとの予定なしにする（getPost と同じ。練習は、消しても報告に ID が残る）
  const existing = await findExistingSchedules(drafts.flatMap(({ source }) => (source ? [source] : [])))
  return drafts.map((draft) => (draft.source && !existing.has(scheduleKey(draft.source)) ? { ...draft, source: null } : draft))
}

/** 活動報告を1件返す。下書きは管理者にしか見せない（存在も知らせない） */
export async function getPost(viewer: Actor | null, id: string): Promise<PostDetail> {
  const post = await findPostDetail(id, viewer?.id ?? null)
  if (!post || (post.status === 'draft' && !isAdminRole(viewer?.role))) throw new NotFoundError('活動報告が見つかりませんでした')
  // 元の予定が削除されていたら、予定へのリンクを出さない（押した先が「見つかりません」にならないように）
  if (post.source && !(await findExistingSchedules([post.source])).has(scheduleKey(post.source))) return { ...post, source: null }
  return post
}

/** 読み終わったあとに開ける、前後の活動報告。下書きには出さない（公開した報告の並びに入っていないため） */
export async function getPostNeighbors(post: PostDetail): Promise<PostNeighbors> {
  return post.status === 'published' ? findNeighborPosts(post) : { older: null, newer: null }
}

export function listPostsOfMember(userId: string) {
  return findPostsOfMember(userId)
}

/** 開催した予定から、報告の下書きを組み立てる（保存はしない） */
export async function getReportDraft(
  actor: Actor,
  kind: ScheduleKind,
  id: string
): Promise<{ title: string; parts: ReportParts; participantIds: string[]; nextSongs: { title: string }[]; source: PostSource; existingPostId: string | null; existingPostPath: string | null }> {
  assertAdmin(actor)
  const schedule = await getSchedule(actor, kind, id)
  // すでに報告があれば、新しく書かせずに、そちらへ案内する（公開済みなら報告そのもの、下書きなら編集画面）
  const existingPostPath = schedule.reportPostId ? `/posts/${schedule.reportPostId}` : schedule.draftPostId ? `/posts/${schedule.draftPostId}/edit` : null
  const nextSongs = kind === 'activity' && schedule.date ? await listNextLiveSongs(schedule.date) : []
  return { ...buildReportDraft(schedule), nextSongs, source: { kind, id }, existingPostId: schedule.reportPostId ?? schedule.draftPostId, existingPostPath }
}

async function getScheduleIfExists(viewer: Actor, { kind, id }: PostSource) {
  try {
    return await getSchedule(viewer, kind, id)
  } catch (err) {
    if (err instanceof NotFoundError) return null
    throw err
  }
}

/** 活動報告を作成する。公開したら newlyPublished が true になる（お知らせメールの判断に使う） */
export async function createPostAsAdmin(actor: Actor, raw: RawPostInput): Promise<{ id: string; newlyPublished: boolean }> {
  assertAdmin(actor)
  const input = parsePostInput(raw, { imageBase: imagePublicBase(), videoBase: videoPublicBase() })
  // 書いている間に予定が消されていたら、予定とのつながりだけ外して保存する（書いた内容を無駄にしない）
  const schedule = input.source && (await getScheduleIfExists(actor, input.source))
  if (schedule?.reportPostId || schedule?.draftPostId) throw new ValidationError('この予定の活動報告はすでにあります。そちらを編集してください。')
  const source = schedule ? input.source : null
  // 画面を開いたあとで退会した人が混ざっていても、保存は止めない（その人だけ外す）
  const id = await createPost({ ...input, source, participantIds: await keepExistingUserIds(input.participantIds) }, actor.id)
  return { id, newlyPublished: input.status === 'published' }
}

/**
 * 活動報告を更新する。
 * @param baseVersion 編集画面を開いたときの version（getPost が返す）。その後にほかの人が更新していたら、保存しない
 * @returns removedMedia: この更新で外された写真・動画の URL（保存先の片付けに使う）。version: この保存のあとの version（続けて直すときに使う）
 */
export async function updatePostAsAdmin(
  actor: Actor,
  id: string,
  raw: RawPostInput,
  now: Date,
  baseVersion: string
): Promise<{ id: string; newlyPublished: boolean; removedMedia: string[]; version: string }> {
  assertAdmin(actor)
  const current = await findPostForEdit(id)
  if (!current) throw new NotFoundError('活動報告が見つかりませんでした')
  // 2人が同じ報告を開いて順に保存すると、あとの人の保存で、先の人が足した写真・動画が外れて、保存先からも消える。
  // それを防ぐため、開いたときから変わっていたら止める
  if (current.updatedAt.toISOString() !== baseVersion) throw new UpdatedSinceOpenedError('報告')
  const input = parsePostInput(raw, {
    imageBase: imagePublicBase(),
    videoBase: videoPublicBase(),
    existing: [...current.images, ...current.videoUrls],
  })
  // いちど公開した報告は、下書きに戻さない（メンバーが開いていたページが消えるのを避ける）
  const status = current.status === 'draft' ? input.status : 'published'
  const newlyPublished = current.status === 'draft' && status === 'published'
  // 確認してから書き込むまでの間に更新された場合も、同じように止める
  const participantIds = await keepExistingUserIds(input.participantIds)
  const savedAt = await updatePost(id, { ...input, status, participantIds }, newlyPublished, now, current.updatedAt)
  if (!savedAt) throw new UpdatedSinceOpenedError('報告')
  const kept = new Set([...input.images, ...input.videoUrls])
  const keptIds = new Set(youtubeIds(input.youtubeUrls))
  const removedYouTube = current.youtubeUrls.filter((url) => youtubeIds([url]).some((videoId) => !keptIds.has(videoId)))
  return { id, newlyPublished, removedMedia: [...[...current.images, ...current.videoUrls].filter((url) => !kept.has(url)), ...removedYouTube], version: savedAt.toISOString() }
}

/** @returns removedMedia: 消した報告に付いていた写真・動画の URL（保存先の片付けに使う） */
export async function deletePostAsAdmin(actor: Actor, id: string): Promise<{ removedMedia: string[] }> {
  assertAdmin(actor)
  const current = await findPostForEdit(id)
  if (!current) throw new NotFoundError('活動報告が見つかりませんでした')
  await deletePost(id)
  return { removedMedia: [...current.images, ...current.videoUrls, ...current.youtubeUrls] }
}

/**
 * 報告から外された写真・動画を、保存先から消す。このサイトから YouTube に上げた動画は、YouTube から消す。
 * ほかの報告で使われているものと、このサイトから上げていないもの（手で貼った YouTube など）には触らない。
 * 保存先から YouTube へ移した動画は、元の動画と YouTube の動画の両方を消す（片方だけ残さない）。
 */
export async function cleanUpPostMedia(urls: string[]): Promise<void> {
  const unused = await filterUnusedMedia(urls)
  const { images, videos } = splitMediaByStore(unused, { imageBase: imagePublicBase(), videoBase: videoPublicBase() })
  await removePostImages(images)
  await removeVideos(videos)
  const ids = [...youtubeIds(urls), ...(await findMoves(videos)).map((video) => video.id)]
  const originals = await removeSiteVideos(await filterUnusedYouTubeIds(ids), async (id) => (await filterUnusedYouTubeIds([id])).length > 0)
  await removeVideos(await filterUnusedMedia(originals))
}

/**
 * サイトから上げた動画の、YouTube 側の題名とサムネを、報告に合わせる。
 * 下書きの間は合わせない（公開中の報告にも付いている動画だと、下書きの題名がだれにでも見えてしまう）
 */
export async function syncPostVideos(id: string): Promise<void> {
  const post = await findPostForEdit(id)
  if (post?.status !== 'published') return
  await syncVideoTexts(youtubeIds(post.youtubeUrls), { title: post.title, path: `/posts/${id}` })
  await syncPostThumbnails(id)
}

/**
 * 入力フォームで送ったあと、保存せずに「外す」とした写真・動画を、保存先から消す（管理者）。
 * どの報告にも使われていないものだけを消す（確認は cleanUpPostMedia が行う）ので、
 * 登録済みの報告の写真・動画が消えることはない。
 */
export async function discardUnsavedMedia(actor: Actor, urls: unknown): Promise<void> {
  assertAdmin(actor)
  const list = (Array.isArray(urls) ? urls : []).filter((url): url is string => typeof url === 'string').slice(0, 20)
  await cleanUpPostMedia(list)
}

async function assertPublished(id: string): Promise<void> {
  if ((await postStatus(id)) !== 'published') throw new NotFoundError('活動報告が見つかりませんでした')
}

export async function setLike(actor: Actor, postId: string, liked: boolean): Promise<void> {
  await assertPublished(postId)
  if (liked) await addLike(postId, actor.id)
  else await removeLike(postId, actor.id)
}

export async function addPostComment(actor: Actor, postId: string, content: unknown): Promise<void> {
  const text = typeof content === 'string' ? content.trim() : ''
  if (!text) throw new ValidationError('コメントを入力してください')
  if (text.length > 1000) throw new ValidationError('コメントは1000文字以内で入力してください')
  await assertPublished(postId)
  await createPostComment(postId, actor.id, text)
}

/** コメントを削除する。書いた本人と管理者だけ */
export async function removePostComment(actor: Actor, commentId: string): Promise<string> {
  const comment = await findPostComment(commentId)
  if (!comment?.postId) throw new NotFoundError('コメントが見つかりませんでした')
  assertOwnerOrAdmin(actor, comment.userId)
  await deletePostComment(commentId)
  return comment.postId
}
