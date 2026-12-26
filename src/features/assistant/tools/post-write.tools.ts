// 活動報告を作る・変える・公開する道具。写真・動画・YouTube は足すだけで、外すことはできない（外すと、元のファイルも消えるため）。
import { ValidationError } from '@/lib/errors'
import { imagePublicBase, videoPublicBase } from '@/lib/storage-urls'
import { formatWallClock } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName } from '@/features/members/members.types'
import { extractYouTubeId, parsePostInput } from '@/features/posts/posts.logic'
import { createPostAsAdmin, getPost, getReportDraft, notifyPostPublished, syncPostVideoTexts, updatePostAsAdmin } from '@/features/posts/posts.service'
import type { PostDetail, PostInput } from '@/features/posts/posts.types'
import { getSchedule } from '@/features/schedule/schedule.service'
import { pickFiles } from '../assistant.files'
import type { Confirmation } from '../assistant.types'
import { requiredKind } from './schedule.tools'
import { assertStored } from './stored-files'
import { ID_SCHEMA, KIND_SCHEMA, MAIL_WARNING, changedRows, optionalText, requiredText, textList, type AssistantTool, type ToolContext, type ToolInput } from './tool'

const postPath = (id: string) => `/posts/${id}`
const editPath = (id: string) => `/posts/${id}/edit`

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

async function participantNames(ids: string[]): Promise<string> {
  const names = new Map((await listActiveMembers()).map((m) => [m.id, displayName(m)]))
  return ids.map((id) => names.get(id) ?? '（退会した人）').join('、')
}

const PARTICIPANTS_SCHEMA = { type: 'array', items: { type: 'string' }, description: '参加したメンバーの名前。残す人も含めてすべて並べる' }
const MEDIA_SCHEMA = {
  photos: { type: 'array', items: { type: 'string' }, description: '足す写真の名前。<files> にあるもの（例: 写真1）。続きは「写真1〜写真12」のように1つにまとめて書ける' },
  videos: { type: 'array', items: { type: 'string' }, description: '足す動画の名前。<files> にあるもの（例: 動画1）' },
  add_youtube_urls: { type: 'array', items: { type: 'string' }, description: '足す YouTube の動画の URL（利用者が URL で伝えたもの）' },
}

/** 足す写真と動画を、保存する欄ごとに分ける。サイトから YouTube に上げた動画は、貼った URL と同じ欄に入る */
async function pickMedia(ctx: ToolContext, input: ToolInput): Promise<{ images: string[]; videoUrls: string[]; youtubeUrls: string[] }> {
  const videos = pickFiles(ctx.files, 'video', textList(input, 'videos') ?? [])
  const images = pickFiles(ctx.files, 'photo', textList(input, 'photos') ?? [])
  await assertStored(ctx.files, [...images, ...videos])
  const isYouTube = (url: string) => extractYouTubeId(url) !== null
  return {
    images,
    videoUrls: videos.filter((url) => !isYouTube(url)),
    youtubeUrls: [...(textList(input, 'add_youtube_urls') ?? []), ...videos.filter(isYouTube)],
  }
}

const videoCount = (post: Pick<PostInput, 'videoUrls' | 'youtubeUrls'>) => post.videoUrls.length + post.youtubeUrls.length

/** 会話の中で送ったものは本数だけを、利用者が URL で伝えた YouTube は、そのまま見せる */
const pastedUrls = (ctx: ToolContext, urls: string[]) => urls.filter((url) => !ctx.files.some((file) => file.url === url)).join('\n')

async function publishConfirmation(ctx: ToolContext, post: PostInput): Promise<Confirmation> {
  const pasted = pastedUrls(ctx, post.youtubeUrls)
  const schedule = post.source ? await getSchedule(ctx.actor, post.source.kind, post.source.id) : null
  return {
    title: '活動報告を公開する',
    rows: [
      { label: '予定', value: schedule ? [schedule.title, schedule.date && formatWallClock(schedule.date, 'full')].filter(Boolean).join('、') : '（なし）' },
      { label: '題名', value: post.title },
      { label: '本文', value: post.content || '（なし）' },
      { label: '参加者', value: (await participantNames(post.participantIds)) || '（なし）' },
      { label: '写真', value: `${post.images.length}枚` },
      { label: '動画', value: `${videoCount(post)}本` },
      ...(pasted ? [{ label: 'YouTube', value: pasted }] : []),
    ],
    photos: post.images,
    warnings: [MAIL_WARNING, '公開すると下書きには戻せません'],
  }
}

/** いまの内容に、変えるところを重ねる */
async function mergePost(ctx: ToolContext, current: PostDetail, input: ToolInput) {
  const names = textList(input, 'participants')
  const added = await pickMedia(ctx, input)
  return {
    title: optionalText(input, 'title') ?? current.title,
    content: optionalText(input, 'content') ?? current.content,
    youtubeUrls: [...current.youtubeUrls, ...added.youtubeUrls],
    videoUrls: [...current.videoUrls, ...added.videoUrls],
    images: [...current.images, ...added.images],
    participantIds: names ? await memberIds(names) : current.participants.map((p) => p.id),
    status: input.publish === true ? 'published' : current.status,
    sourceKind: current.source?.kind,
    sourceId: current.source?.id,
  }
}

export const postWriteTools: AssistantTool[] = [
  {
    name: 'create_report',
    description:
      '活動報告を作る。予定を指定すると、日時・場所・参加した人・課題曲が自動で入る（title と content を省略すれば、その自動の文面になる）。publish: true なら公開され、メンバー全員にお知らせメールが届く（実行の前に、画面で利用者の確認が入る）。公開しなければ下書きになり、管理者にしか見えず、メールも飛ばない。',
    properties: {
      schedule_kind: KIND_SCHEMA,
      schedule_id: { type: 'string', description: 'もとになる予定の id' },
      title: { type: 'string', description: '100文字まで' },
      content: { type: 'string', description: '本文。予定を指定して省略すると自動で作られる。書くときは、日時・場所・課題曲の行も含めて全体を渡す。参加した人は participants で渡し、本文には書かない' },
      participants: { ...PARTICIPANTS_SCHEMA, description: '参加したメンバーの名前。予定を指定して省略すると、出欠で「参加」の人が入る' },
      ...MEDIA_SCHEMA,
      publish: { type: 'boolean', description: 'true で公開、省略すると下書き' },
    },
    adminOnly: true,
    status: '活動報告を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { actor } = ctx
      const source = input.schedule_id ? { kind: requiredKind({ kind: input.schedule_kind }), id: requiredText(input, 'schedule_id') } : null
      const base = source ? await getReportDraft(actor, source.kind, source.id) : null
      if (base?.existingPostPath) throw new ValidationError(`この予定の活動報告は、すでにあります（${base.existingPostPath}）`)
      const names = textList(input, 'participants')
      const publishing = input.publish === true
      const raw = {
        title: optionalText(input, 'title') || base?.title,
        content: optionalText(input, 'content') || base?.content,
        ...(await pickMedia(ctx, input)),
        participantIds: names ? await memberIds(names) : (base?.participantIds ?? []),
        status: publishing ? 'published' : 'draft',
        sourceKind: source?.kind,
        sourceId: source?.id,
      }
      const post = parsePostInput(raw, { imageBase: imagePublicBase(), videoBase: videoPublicBase() })
      return {
        ...(publishing ? { confirm: await publishConfirmation(ctx, post) } : { also: `活動報告の下書き「${post.title}」を作る` }),
        run: async () => {
          const { id, newlyPublished } = await createPostAsAdmin(actor, raw)
          ctx.defer('post.syncVideos', () => syncPostVideoTexts(id))
          if (newlyPublished) ctx.defer('post.notify', () => notifyPostPublished(actor.id, id))
          return {
            result: { ok: true, id, path: postPath(id), edit_path: editPath(id) },
            done: newlyPublished ? { label: `活動報告「${post.title}」を公開しました`, href: postPath(id) } : { label: `下書き「${post.title}」を作りました`, href: editPath(id) },
          }
        },
      }
    },
  },
  {
    name: 'update_post',
    description:
      '活動報告を変える。変える項目だけを指定する。写真・動画・YouTube は足すだけで、外せない。下書きに publish: true を指定すると公開され、メンバー全員にお知らせメールが届く。先に get_post で全文と version を調べる。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      version: { type: 'string', description: 'get_post の結果にある version をそのまま渡す（読んだあとに、ほかの人が直していないかを確かめるため）' },
      title: { type: 'string' },
      content: { type: 'string', description: '本文の全体。一部だけ直すときも、直さないところを省かずに全体を渡す' },
      participants: PARTICIPANTS_SCHEMA,
      ...MEDIA_SCHEMA,
      publish: { type: 'boolean' },
    },
    required: ['id', 'version'],
    adminOnly: true,
    status: '活動報告の変更を準備中',
    writes: true,
    prepare: async (ctx, input) => {
      const { actor, now, defer } = ctx
      const current = await getPost(actor, requiredText(input, 'id'))
      if (input.version !== current.version) throw new ValidationError('読んだあとに内容が変わっているか、version が正しくありません。get_post でもう一度調べてください')
      const raw = await mergePost(ctx, current, input)
      const next = parsePostInput(raw, { imageBase: imagePublicBase(), videoBase: videoPublicBase(), existing: [...current.images, ...current.videoUrls] })
      const publishing = current.status === 'draft' && next.status === 'published'
      const rows = changedRows([
        { label: '題名', before: current.title, after: next.title },
        { label: '参加者', before: await participantNames(current.participants.map((p) => p.id)), after: await participantNames(next.participantIds) },
        { label: '写真', before: `${current.images.length}枚`, after: `${next.images.length}枚` },
        { label: '動画', before: `${videoCount(current)}本`, after: `${videoCount(next)}本` },
      ])
      const pasted = pastedUrls(ctx, next.youtubeUrls.filter((url) => !current.youtubeUrls.includes(url)))
      if (pasted) rows.push({ label: '足す YouTube', value: pasted })
      // 本文は長いので、前と後を分けて見せる
      if (current.content !== next.content) rows.push({ label: '前の本文', value: current.content || '（なし）' }, { label: '新しい本文', value: next.content || '（なし）' })
      if (rows.length === 0 && !publishing) throw new ValidationError('変わるところがありません')
      const warnings = next.content.length < current.content.length / 2 ? ['本文が今の半分より短くなります'] : []
      const published = publishing ? await publishConfirmation(ctx, next) : null
      return {
        confirm: published
          ? { ...published, warnings: [...warnings, ...published.warnings] }
          : {
              title: `活動報告${current.status === 'draft' ? 'の下書き' : ''}「${current.title}」を変更する`,
              rows,
              photos: next.images.filter((url) => !current.images.includes(url)),
              warnings,
            },
        run: async () => {
          const saved = await updatePostAsAdmin(actor, current.id, raw, now, current.version)
          defer('post.syncVideos', () => syncPostVideoTexts(saved.id))
          if (saved.newlyPublished) defer('post.notify', () => notifyPostPublished(actor.id, saved.id))
          return { result: { ok: true, path: postPath(saved.id) }, done: { label: `活動報告「${next.title}」を${publishing ? '公開しました' : '変更しました'}`, href: postPath(saved.id) } }
        },
      }
    },
  },
]
