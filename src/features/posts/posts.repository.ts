// 活動報告のデータベース読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT, type PersonRef } from '@/features/members/members.types'
import { youtubeIds } from './posts.logic'
import type { DraftSummary, MonthCount, PostDetail, PostInput, PostNeighbors, PostSource, PostStatus, PostSummary, PostWithYouTube } from './posts.types'

const SUMMARY_SELECT = {
  id: true,
  title: true,
  content: true,
  createdAt: true,
  status: true,
  images: true,
  videoUrls: true,
  youtubeUrls: true,
  user: { select: PERSON_SELECT },
  _count: { select: { likes: true, comments: true } },
} as const satisfies Prisma.PostSelect

type SummaryRow = Prisma.PostGetPayload<{ select: typeof SUMMARY_SELECT }>

function toSummary(row: SummaryRow): PostSummary {
  return {
    id: row.id,
    title: row.title,
    content: row.content ?? '',
    createdAt: row.createdAt,
    status: row.status === 'draft' ? 'draft' : 'published',
    author: row.user,
    images: row.images,
    videoUrls: row.videoUrls,
    youtubeUrls: row.youtubeUrls,
    likeCount: row._count.likes,
    commentCount: row._count.comments,
  }
}

function sourceOf(row: { activityScheduleId: string | null; eventId: string | null }): PostSource | null {
  if (row.activityScheduleId) return { kind: 'activity', id: row.activityScheduleId }
  return row.eventId ? { kind: 'event', id: row.eventId } : null
}

/** 公開済みの活動報告を新しい順に返す */
export async function findPublishedPosts(options: { range?: { from: Date; before: Date } | null; skip?: number; take: number }): Promise<{ items: PostSummary[]; total: number }> {
  const where: Prisma.PostWhereInput = {
    status: 'published',
    ...(options.range ? { createdAt: { gte: options.range.from, lt: options.range.before } } : {}),
  }
  const [rows, total] = await Promise.all([
    prisma.post.findMany({ where, orderBy: { createdAt: 'desc' }, skip: options.skip ?? 0, take: options.take, select: SUMMARY_SELECT }),
    prisma.post.count({ where }),
  ])
  return { items: rows.map(toSummary), total }
}

/** 公開済みの活動報告を、探すために全部返す（新しい順） */
export async function findPostsToSearch(): Promise<{ id: string; title: string; content: string; createdAt: Date; people: PersonRef[]; source: PostSource | null }[]> {
  const rows = await prisma.post.findMany({
    where: { status: 'published' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, title: true, content: true, createdAt: true, eventId: true, activityScheduleId: true, participants: { where: { status: 'participating' }, select: { user: { select: PERSON_SELECT } } } },
  })
  return rows.map(({ participants, content, eventId, activityScheduleId, ...row }) => ({ ...row, content: content ?? '', people: participants.map((p) => p.user), source: sourceOf({ eventId, activityScheduleId }) }))
}

/** postIds のうち、この人がいいねした報告 */
export async function findLikedPostIds(userId: string, postIds: string[]): Promise<Set<string>> {
  if (postIds.length === 0) return new Set()
  const rows = await prisma.postLike.findMany({ where: { userId, postId: { in: postIds } }, select: { postId: true } })
  return new Set(rows.map((row) => row.postId))
}

/** 公開済みの活動報告のうち、この報告の1つ前（古いほう）と1つ後（新しいほう） */
export async function findNeighborPosts(post: { id: string; createdAt: Date }): Promise<PostNeighbors> {
  const select = { id: true, title: true } as const
  const at = post.createdAt
  // 同じ時刻に作られた報告があっても行き来できるように、時刻が同じなら id の順にする
  const [older, newer] = await Promise.all([
    prisma.post.findFirst({
      where: { status: 'published', OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: post.id } }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select,
    }),
    prisma.post.findFirst({
      where: { status: 'published', OR: [{ createdAt: { gt: at } }, { createdAt: at, id: { gt: post.id } }] },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select,
    }),
  ])
  return { older, newer }
}

export async function findDraftPosts(): Promise<DraftSummary[]> {
  const rows = await prisma.post.findMany({ where: { status: 'draft' }, orderBy: { updatedAt: 'desc' }, select: { ...SUMMARY_SELECT, updatedAt: true, eventId: true, activityScheduleId: true } })
  return rows.map((row) => ({ ...toSummary(row), savedAt: row.updatedAt, source: sourceOf(row) }))
}

/** 月ごとの公開件数（日本時刻の月で数える） */
export async function countPostsByMonth(): Promise<MonthCount[]> {
  const rows = await prisma.$queryRaw<{ month: string; count: bigint }[]>`
    SELECT to_char("createdAt" + interval '9 hours', 'YYYY-MM') AS month, count(*) AS count
    FROM "Post"
    WHERE "status" = 'published'
    GROUP BY 1
    ORDER BY 1 DESC
    LIMIT 36`
  return rows.map((row) => ({ month: row.month, count: Number(row.count) }))
}

export async function findPostDetail(id: string, viewerId: string | null): Promise<PostDetail | null> {
  const row = await prisma.post.findUnique({
    where: { id },
    select: {
      ...SUMMARY_SELECT,
      updatedAt: true,
      eventId: true,
      activityScheduleId: true,
      participants: { where: { status: 'participating' }, select: { user: { select: PERSON_SELECT } }, orderBy: { createdAt: 'asc' } },
      comments: { select: { id: true, content: true, createdAt: true, user: { select: PERSON_SELECT } }, orderBy: { createdAt: 'asc' } },
      likes: viewerId ? { where: { userId: viewerId }, select: { id: true } } : false,
    },
  })
  if (!row) return null
  return {
    ...toSummary(row),
    version: row.updatedAt.toISOString(),
    participants: row.participants.map((p) => p.user),
    likedByViewer: Array.isArray(row.likes) && row.likes.length > 0,
    comments: row.comments,
    source: sourceOf(row),
  }
}

/** 編集の可否や URL の検証に使う、最小限の情報 */
export async function findPostForEdit(id: string) {
  return prisma.post.findUnique({ where: { id }, select: { id: true, title: true, status: true, userId: true, images: true, videoUrls: true, youtubeUrls: true, updatedAt: true } })
}

function sourceColumns(input: PostInput) {
  return {
    activityScheduleId: input.source?.kind === 'activity' ? input.source.id : null,
    eventId: input.source?.kind === 'event' ? input.source.id : null,
  }
}

export async function createPost(input: PostInput, userId: string): Promise<string> {
  const created = await prisma.post.create({
    data: {
      title: input.title,
      content: input.content,
      youtubeUrls: input.youtubeUrls,
      videoUrls: input.videoUrls,
      images: input.images,
      status: input.status,
      userId,
      ...sourceColumns(input),
      participants: { create: input.participantIds.map((id) => ({ userId: id, status: 'participating' })) },
    },
    select: { id: true },
  })
  return created.id
}

/**
 * 活動報告を更新する。参加者は入力の一覧で置き換える。読み込んだとき（expectedUpdatedAt）から誰も更新していない場合だけ書き込む。
 * @param publishNow 下書きを公開するとき true。作成日時を公開した時刻にする
 * @returns 書き込めたら、この書き込みでの更新時刻。ほかの人が先に更新していたら、何も変えずに null
 */
export async function updatePost(id: string, input: PostInput, publishNow: boolean, now: Date, expectedUpdatedAt: Date): Promise<Date | null> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.post.updateMany({
      where: { id, updatedAt: expectedUpdatedAt },
      data: {
        title: input.title,
        content: input.content,
        youtubeUrls: input.youtubeUrls,
        videoUrls: input.videoUrls,
        images: input.images,
        status: input.status,
        ...(publishNow ? { createdAt: now } : {}),
      },
    })
    if (count === 0) return null
    await tx.postParticipant.deleteMany({ where: { postId: id, userId: { notIn: input.participantIds } } })
    await tx.postParticipant.createMany({
      data: input.participantIds.map((userId) => ({ postId: id, userId, status: 'participating' })),
      skipDuplicates: true,
    })
    await tx.postParticipant.updateMany({ where: { postId: id, userId: { in: input.participantIds } }, data: { status: 'participating' } })
    // 同じトランザクションの中で読む（あとから読み直すと、その間にほかの人が保存した時刻を拾うことがある）
    return (await tx.post.findUniqueOrThrow({ where: { id }, select: { updatedAt: true } })).updatedAt
  })
}

export async function deletePost(id: string): Promise<void> {
  await prisma.post.delete({ where: { id } })
}

/** 動画の付いた活動報告（下書きを含む）を、新しい順に返す */
export async function findPostsWithVideos(): Promise<{ id: string; title: string; status: string; createdAt: Date; videoUrls: string[] }[]> {
  return prisma.post.findMany({
    where: { videoUrls: { isEmpty: false } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, title: true, status: true, createdAt: true, videoUrls: true },
  })
}

/** 保存先の動画か YouTube の動画が付いた活動報告（下書きを含む） */
export async function findPostsWithAnyVideos(): Promise<{ id: string; updatedAt: Date; videoUrls: string[]; youtubeUrls: string[] }[]> {
  return prisma.post.findMany({
    where: { OR: [{ videoUrls: { isEmpty: false } }, { youtubeUrls: { isEmpty: false } }] },
    select: { id: true, updatedAt: true, videoUrls: true, youtubeUrls: true },
  })
}

/**
 * 報告に付いている動画を入れ替える。読み込んだあとにほかの人が更新していたら、何も変えずに false を返す
 * @param renamed 入れ替える動画の、前の URL → 新しい URL。付いている曲も、新しい URL に付け替える
 */
export async function replacePostVideos(post: { id: string; updatedAt: Date }, videos: { videoUrls: string[]; youtubeUrls: string[] }, renamed: Map<string, string>): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.post.updateMany({ where: { id: post.id, updatedAt: post.updatedAt }, data: videos })
    if (count === 0) return false
    for (const [videoUrl, next] of renamed) await tx.postSong.updateMany({ where: { postId: post.id, videoUrl }, data: { videoUrl: next } })
    return true
  })
}

/** YouTube の動画が付いた活動報告（下書きを含む）を、新しい順に返す */
export async function findPostsWithYouTube(): Promise<PostWithYouTube[]> {
  const rows = await prisma.post.findMany({
    where: { youtubeUrls: { isEmpty: false } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, title: true, status: true, createdAt: true, youtubeUrls: true, eventId: true, activityScheduleId: true },
  })
  return rows.map(({ eventId, activityScheduleId, ...row }) => ({ ...row, source: sourceOf({ eventId, activityScheduleId }) }))
}

/** 渡した YouTube の動画 ID のうち、どの活動報告（下書きを含む）にも付いていないもの。URL の書き方の違いは、同じ動画として扱う */
export async function filterUnusedYouTubeIds(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return []
  const used = new Set((await findPostsWithYouTube()).flatMap((post) => youtubeIds(post.youtubeUrls)))
  return ids.filter((id) => !used.has(id))
}

/** 渡した写真・動画の URL のうち、どの活動報告（下書きを含む）にも使われていないもの */
export async function filterUnusedMedia(urls: string[]): Promise<string[]> {
  if (urls.length === 0) return []
  const rows = await prisma.post.findMany({
    where: { OR: [{ images: { hasSome: urls } }, { videoUrls: { hasSome: urls } }] },
    select: { images: true, videoUrls: true },
  })
  const used = new Set(rows.flatMap((row) => [...row.images, ...row.videoUrls]))
  return urls.filter((url) => !used.has(url))
}

export async function postStatus(id: string): Promise<PostStatus | null> {
  const row = await prisma.post.findUnique({ where: { id }, select: { status: true } })
  if (!row) return null
  return row.status === 'draft' ? 'draft' : 'published'
}

/** いいねを付ける。すでに付いていても成功にする（二重押し・再送でエラーにしない） */
export async function addLike(postId: string, userId: string): Promise<void> {
  await prisma.postLike.createMany({ data: [{ postId, userId }], skipDuplicates: true })
}

export async function removeLike(postId: string, userId: string): Promise<void> {
  await prisma.postLike.deleteMany({ where: { postId, userId } })
}

export async function createPostComment(postId: string, userId: string, content: string): Promise<void> {
  await prisma.comment.create({ data: { postId, userId, content } })
}

export async function findPostComment(id: string) {
  return prisma.comment.findUnique({ where: { id }, select: { id: true, userId: true, postId: true } })
}

export async function deletePostComment(id: string): Promise<void> {
  await prisma.comment.delete({ where: { id } })
}

/** メンバーが書いた・参加した活動報告（プロフィール用。公開済みのみ） */
export async function findPostsOfMember(userId: string, take = 5) {
  const select = { id: true, title: true, createdAt: true } as const
  const [written, joined, writtenCount, joinedCount] = await Promise.all([
    prisma.post.findMany({ where: { userId, status: 'published' }, orderBy: { createdAt: 'desc' }, take, select }),
    prisma.post.findMany({
      where: { status: 'published', participants: { some: { userId, status: 'participating' } } },
      orderBy: { createdAt: 'desc' }, take, select,
    }),
    prisma.post.count({ where: { userId, status: 'published' } }),
    prisma.post.count({ where: { status: 'published', participants: { some: { userId, status: 'participating' } } } }),
  ])
  return { written, joined, writtenCount, joinedCount }
}
