// 活動報告を調べる・コメントを書く・いいねを押す道具。作る・変えるのは post-write.tools.ts。
import { ValidationError } from '@/lib/errors'
import { isAdminRole } from '@/lib/roles'
import { formatInstant, formatWallClock } from '@/lib/wallclock'
import { formatDuration } from '@/features/media/media.logic'
import { displayName } from '@/features/members/members.types'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { excerpt } from '@/features/posts/post-digest'
import { getSongChoices, listPostSongs, listPostVideos } from '@/features/posts/post-songs.service'
import { addPostComment, getPost, listDrafts, listPosts, searchPublishedPosts, setLike } from '@/features/posts/posts.service'
import type { PostSummary } from '@/features/posts/posts.types'
import { ID_SCHEMA, commentText, optionalText, readTool, requiredText, type AssistantTool } from './tool'

const postPath = (id: string) => `/posts/${id}`
const editPath = (id: string) => `/posts/${id}/edit`

const describePost = (post: PostSummary) => ({
  id: post.id,
  path: postPath(post.id),
  title: post.title,
  date: formatInstant(post.createdAt, 'date'),
  excerpt: excerpt(post.content, 100),
  photos: post.images.length,
  videos: post.videoUrls.length + post.youtubeUrls.length,
  likes: post.likeCount,
  comments: post.commentCount,
})

export const postTools: AssistantTool[] = [
  readTool({
    name: 'list_posts',
    description: '公開されている活動報告の一覧を、新しい順に調べる。query を指定すると、題名・本文・参加した人・もとの予定の題名と場所と課題曲から探す（新しい順に50件まで。total は見つかった全部の数。month と page は使わない。matched は題名のほかで一致した所）。date は報告を書いた日で、活動した日ではない。',
    properties: { query: { type: 'string', description: '探すことば。空白で区切ると、すべてを含むもの。例: 曲名、場所、名前' }, month: { type: 'string', description: 'この月のものだけ（例: 2026-12）' }, page: { type: 'integer', description: 'ページ番号。1ページ10件' } },
    status: '活動報告を確認中',
    read: async ({ actor }, input) => {
      const query = optionalText(input, 'query')?.trim()
      if (query) {
        const { hits, total } = await searchPublishedPosts(actor, query)
        return { total, posts: hits.map(({ id, title, createdAt, matches }) => ({ id, path: postPath(id), title, date: formatInstant(createdAt, 'date'), matched: matches.map(({ label, before, hit, after }) => `${label}: ${before}${hit}${after}`) })) }
      }
      const { items, total, page, pages } = await listPosts({ month: optionalText(input, 'month'), page: typeof input.page === 'number' ? input.page : 1, perPage: 10 })
      return { total, page, pages, posts: items.map(describePost) }
    },
  }),
  readTool({
    name: 'list_report_drafts',
    description: '活動報告の下書きの一覧を調べる。',
    properties: {},
    adminOnly: true,
    status: '下書きを確認中',
    read: async ({ actor }) => ({ drafts: (await listDrafts(actor)).map((post) => ({ ...describePost(post), saved_at: formatInstant(post.savedAt, 'short'), edit_path: editPath(post.id) })) }),
  }),
  readTool({
    name: 'get_post',
    description:
      '活動報告1件の全文・参加者・動画と付いている曲・コメントを調べる。song_choices は、動画に付けられる曲（管理者だけ）。もとの予定がライブなら、その課題曲。練習の報告と、予定の無い報告では、活動した日（予定が無ければ、報告を書いた日）からあとでいちばん近いライブの課題曲。あとに課題曲のあるライブが無ければ、その日より前のいちばん新しいライブの課題曲になる。song_choices_from がそのライブ（date はライブの日）なので、活動した日より前のライブのときは、次のライブの曲とは言わない。edit_path は編集画面（管理者だけ）。date は報告を書いた日で、活動した日ではない。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '活動報告を確認中',
    read: async ({ actor }, input) => {
      const post = await getPost(actor, requiredText(input, 'id'))
      const [videos, songs] = await Promise.all([listPostVideos(post), listPostSongs(post)])
      const isAdmin = isAdminRole(actor.role)
      const choices = isAdmin && videos.length > 0 ? await getSongChoices(actor, post) : null
      return {
        ...describePost(post),
        ...(isAdmin ? { edit_path: editPath(post.id) } : {}),
        version: post.version,
        status: post.status === 'draft' ? '下書き' : '公開済み',
        author: displayName(post.author),
        content: post.content,
        youtube_urls: post.youtubeUrls,
        videos_list: videos.map(({ url, label }) => ({ label, songs: songs.filter((song) => song.videoUrl === url).map(({ title, start }) => ({ title, start: formatDuration(start) })) })),
        // どのライブの曲かも渡す。予定の無い報告では、関係のない曲が混ざったように見える
        ...(choices && { song_choices: choices.titles, song_choices_from: { title: choices.eventTitle, date: formatWallClock(choices.eventDate, 'date'), path: schedulePath('event', choices.eventId) } }),
        participants: post.participants.map(displayName),
        liked_by_me: post.likedByViewer,
        comments_list: post.comments.slice(-20).map((c) => ({ name: displayName(c.user), content: c.content })),
        schedule: post.source ? schedulePath(post.source.kind, post.source.id) : null,
      }
    },
  }),
  {
    name: 'comment_on_post',
    description: '活動報告に、頼んだ人の名前でコメントを書く。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA, content: { type: 'string', description: '1000文字まで' } },
    required: ['id', 'content'],
    status: 'コメントを準備中',
    writes: true,
    prepare: async ({ actor }, input) => {
      const post = await getPost(actor, requiredText(input, 'id'))
      const content = commentText(input)
      return {
        confirm: { title: `活動報告「${post.title}」にコメントを書く`, rows: [{ label: 'コメント', value: content }], warnings: [] },
        run: async () => {
          await addPostComment(actor, post.id, content)
          return { result: { ok: true }, done: { label: `「${post.title}」にコメントを書きました`, href: postPath(post.id) } }
        },
      }
    },
  },
  {
    name: 'like_post',
    description: '活動報告に、頼んだ人の「いいね」を付ける・外す。',
    properties: { id: ID_SCHEMA, liked: { type: 'boolean', description: 'true で付ける、false で外す' } },
    required: ['id', 'liked'],
    status: 'いいねを登録中',
    writes: true,
    prepare: async ({ actor }, input) => {
      const post = await getPost(actor, requiredText(input, 'id'))
      const { liked } = input
      if (typeof liked !== 'boolean') throw new ValidationError('liked は true か false で指定してください')
      return {
        also: `「${post.title}」の「いいね」を${liked ? '付ける' : '外す'}`,
        run: async () => {
          await setLike(actor, post.id, liked)
          return { result: { ok: true }, done: { label: `「${post.title}」の「いいね」を${liked ? '付けました' : '外しました'}`, href: postPath(post.id) } }
        },
      }
    },
  },
]
