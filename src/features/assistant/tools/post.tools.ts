// 活動報告の道具。
import { ValidationError } from '@/lib/errors'
import { formatInstant } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { schedulePath } from '@/features/schedule/schedule.logic'
import { excerpt } from '@/features/posts/post-digest'
import { parsePostInput } from '@/features/posts/posts.logic'
import {
  addPostComment,
  cleanUpPostMedia,
  createPostAsAdmin,
  deletePostAsAdmin,
  getPost,
  getReportDraft,
  listDrafts,
  listPosts,
  notifyPostPublished,
  setLike,
  syncPostVideoTexts,
  updatePostAsAdmin,
} from '@/features/posts/posts.service'
import type { PostDetail, PostSummary } from '@/features/posts/posts.types'
import { youtubeState } from '@/features/youtube/youtube-connection.service'
import { removalNote } from '@/features/youtube/youtube.logic'
import { requiredKind } from './schedule.tools'
import { ID_SCHEMA, KIND_SCHEMA, MAIL_WARNING, UNDO_WARNING, changedRows, commentText, optionalText, readTool, requiredText, textList, type AssistantTool, type ToolInput } from './tool'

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

/** 名前の一覧を、メンバーの ID にする。だれのことか決められない名前があれば、断って理由を返す */
async function memberIds(names: string[]): Promise<string[]> {
  const members = await listActiveMembers()
  return names.map((raw) => {
    const name = raw.trim()
    const exact = members.filter((member) => displayName(member) === name)
    const found = exact.length > 0 ? exact : members.filter((member) => displayName(member).includes(name))
    if (!name || found.length === 0) throw new ValidationError(`「${name}」というメンバーが見つかりません。list_members で名前を調べてください`)
    if (found.length > 1) throw new ValidationError(`「${name}」に当てはまるメンバーが${found.length}人います。だれのことか、利用者に確かめてください`)
    return found[0].id
  })
}

const PARTICIPANTS_SCHEMA = { type: 'array', items: { type: 'string' }, description: '参加したメンバーの名前。残す人も含めてすべて並べる' }
const YOUTUBE_SCHEMA = { type: 'array', items: { type: 'string' }, description: 'YouTube の動画の URL。残すものも含めてすべて並べる。このサイトから上げた動画は、ここから外すと YouTube からも消える' }

async function mergePost(current: PostDetail, input: ToolInput) {
  const names = textList(input, 'participants')
  return {
    title: optionalText(input, 'title') ?? current.title,
    content: optionalText(input, 'content') ?? current.content,
    youtubeUrls: textList(input, 'youtube_urls') ?? current.youtubeUrls,
    // 写真と動画のファイルは、この道具では変えられない（いまのまま残す）
    videoUrls: current.videoUrls,
    images: current.images,
    participantIds: names ? await memberIds(names) : current.participants.map((p) => p.id),
    status: input.publish === true ? 'published' : current.status,
    sourceKind: current.source?.kind,
    sourceId: current.source?.id,
  }
}

export const postTools: AssistantTool[] = [
  readTool({
    name: 'list_posts',
    description: '公開されている活動報告の一覧を、新しい順に調べる。',
    properties: { month: { type: 'string', description: 'この月のものだけ（例: 2026-12）' }, page: { type: 'integer', description: 'ページ番号。1ページ10件' } },
    status: '活動報告を確認中',
    read: async (_ctx, input) => {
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
    read: async ({ actor }) => ({ drafts: (await listDrafts(actor)).map((post) => ({ ...describePost(post), edit_path: editPath(post.id) })) }),
  }),
  readTool({
    name: 'get_post',
    description: '活動報告1件の全文・参加者・コメントを調べる。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    status: '活動報告を確認中',
    read: async ({ actor }, input) => {
      const post = await getPost(actor, requiredText(input, 'id'))
      return {
        ...describePost(post),
        version: post.version,
        status: post.status === 'draft' ? '下書き' : '公開済み',
        author: displayName(post.author),
        content: post.content,
        youtube_urls: post.youtubeUrls,
        participants: post.participants.map(displayName),
        liked_by_me: post.likedByViewer,
        comments_list: post.comments.slice(-20).map((c) => ({ name: displayName(c.user), content: c.content })),
        schedule: post.source ? schedulePath(post.source.kind, post.source.id) : null,
      }
    },
  }),
  {
    name: 'create_report_draft',
    description:
      '活動報告の下書きを作る。予定を指定すると、日時・場所・参加した人・課題曲が自動で入る（title と content を省略すれば、その自動の文面になる）。下書きは管理者にしか見えず、メールも飛ばない。写真と動画は、できた下書きの編集画面（edit_path）で利用者が足す。',
    properties: {
      schedule_kind: KIND_SCHEMA,
      schedule_id: { type: 'string', description: 'もとになる予定の id' },
      title: { type: 'string', description: '100文字まで' },
      content: { type: 'string', description: '本文。予定を指定して省略すると自動で作られる' },
      participants: { ...PARTICIPANTS_SCHEMA, description: '参加したメンバーの名前。予定を指定して省略すると、出欠で「参加」の人が入る' },
      youtube_urls: YOUTUBE_SCHEMA,
    },
    adminOnly: true,
    status: '活動報告の下書きを作成中',
    writes: true,
    prepare: async ({ actor }, input) => {
      const source = input.schedule_id ? { kind: requiredKind({ kind: input.schedule_kind }), id: requiredText(input, 'schedule_id') } : null
      const base = source ? await getReportDraft(actor, source.kind, source.id) : null
      if (base?.existingPostPath) throw new ValidationError(`この予定の活動報告は、すでにあります（${base.existingPostPath}）`)
      const names = textList(input, 'participants')
      const raw = {
        title: optionalText(input, 'title') || base?.title,
        content: optionalText(input, 'content') || base?.content,
        youtubeUrls: textList(input, 'youtube_urls') ?? [],
        videoUrls: [],
        images: [],
        participantIds: names ? await memberIds(names) : (base?.participantIds ?? []),
        status: 'draft',
        sourceKind: source?.kind,
        sourceId: source?.id,
      }
      return {
        also: `活動報告の下書き「${raw.title}」を作る`,
        run: async () => {
          const { id } = await createPostAsAdmin(actor, raw)
          return { result: { ok: true, id, path: postPath(id), edit_path: editPath(id) }, done: { label: `下書き「${raw.title}」を作りました`, href: editPath(id) } }
        },
      }
    },
  },
  {
    name: 'update_post',
    description:
      '活動報告を変える。変える項目だけを指定する。下書きに publish: true を指定すると公開され、メンバー全員にお知らせメールが届く。写真と動画のファイルは変えられない（編集画面を案内する）。先に get_post で全文と version を調べる。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      version: { type: 'string', description: 'get_post の結果にある version をそのまま渡す（読んだあとに、ほかの人が直していないかを確かめるため）' },
      title: { type: 'string' },
      content: { type: 'string', description: '本文の全体。一部だけ直すときも、直さないところを省かずに全体を渡す' },
      participants: PARTICIPANTS_SCHEMA,
      youtube_urls: YOUTUBE_SCHEMA,
      publish: { type: 'boolean' },
    },
    required: ['id', 'version'],
    adminOnly: true,
    status: '活動報告の変更を準備中',
    writes: true,
    prepare: async ({ actor, now, defer }, input) => {
      const current = await getPost(actor, requiredText(input, 'id'))
      if (input.version !== current.version) throw new ValidationError('読んだあとに内容が変わっているか、version が正しくありません。get_post でもう一度調べてください')
      const raw = await mergePost(current, input)
      // 写真と動画のファイルは変えないので、いま付いているものだけを通す
      parsePostInput(raw, { imageBase: '', videoBase: '', existing: [...current.images, ...current.videoUrls] })
      const publishing = current.status === 'draft' && raw.status === 'published'
      const names = new Map((await listActiveMembers()).map((m) => [m.id, displayName(m)]))
      const participantNames = (ids: string[]) => ids.map((id) => names.get(id) ?? '（退会した人）').join('、')
      const rows = changedRows([
        { label: '題名', before: current.title, after: raw.title },
        { label: '参加者', before: participantNames(current.participants.map((p) => p.id)), after: participantNames(raw.participantIds) },
        { label: 'YouTube', before: current.youtubeUrls.join('\n'), after: raw.youtubeUrls.join('\n') },
      ])
      // 本文は長いので、前と後を分けて見せる
      if (current.content !== raw.content) rows.push({ label: '前の本文', value: current.content || '（なし）' }, { label: '新しい本文', value: raw.content || '（なし）' })
      if (rows.length === 0 && !publishing) throw new ValidationError('変わるところがありません')
      const run = async () => {
        const saved = await updatePostAsAdmin(actor, current.id, raw, now, current.version)
        if (saved.removedMedia.length > 0) defer('post.cleanUpMedia', () => cleanUpPostMedia(saved.removedMedia))
        defer('post.syncVideos', () => syncPostVideoTexts(saved.id))
        if (saved.newlyPublished) defer('post.notify', () => notifyPostPublished(actor.id, saved.id))
        return { result: { ok: true, path: postPath(saved.id) }, done: { label: `活動報告「${raw.title}」を${publishing ? '公開しました' : '変更しました'}`, href: postPath(saved.id) } }
      }
      const warnings = raw.content.length < current.content.length / 2 ? ['本文が今の半分より短くなります'] : []
      if (current.youtubeUrls.some((url) => !raw.youtubeUrls.includes(url))) warnings.push(removalNote(await youtubeState()))
      return {
        confirm: publishing
          ? {
              title: '活動報告を公開する',
              rows: [
                { label: '題名', value: raw.title },
                { label: '本文', value: raw.content || '（なし）' },
                { label: '参加者', value: participantNames(raw.participantIds) || '（なし）' },
                { label: 'YouTube', value: raw.youtubeUrls.join('\n') || '（なし）' },
                { label: '写真・動画', value: `写真 ${raw.images.length}枚、動画 ${raw.videoUrls.length}本` },
              ],
              warnings: [...warnings, MAIL_WARNING, '公開すると下書きには戻せません'],
            }
          : { title: `活動報告${current.status === 'draft' ? 'の下書き' : ''}「${current.title}」を変更する`, rows, warnings },
        run,
      }
    },
  },
  {
    name: 'delete_post',
    description: '活動報告（下書きを含む）を削除する。付いている写真と動画も消える。実行の前に、画面で利用者の確認が入る。',
    properties: { id: ID_SCHEMA },
    required: ['id'],
    adminOnly: true,
    status: '活動報告の削除を準備中',
    writes: true,
    prepare: async ({ actor, defer }, input) => {
      const post = await getPost(actor, requiredText(input, 'id'))
      return {
        confirm: {
          title: post.status === 'draft' ? '活動報告の下書きを削除する' : '活動報告を削除する',
          rows: [
            { label: '題名', value: post.title },
            { label: '日付', value: formatInstant(post.createdAt, 'date') },
            { label: '写真・動画', value: `写真 ${post.images.length}枚、動画 ${post.videoUrls.length + post.youtubeUrls.length}本` },
          ],
          warnings: ['付いている写真・動画・コメントも消えます', ...(post.youtubeUrls.length > 0 ? [removalNote(await youtubeState())] : []), UNDO_WARNING],
        },
        run: async () => {
          const { removedMedia } = await deletePostAsAdmin(actor, post.id)
          if (removedMedia.length > 0) defer('post.cleanUpMedia', () => cleanUpPostMedia(removedMedia))
          return { result: { ok: true }, done: { label: `活動報告「${post.title}」を削除しました`, href: null } }
        },
      }
    },
  },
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
