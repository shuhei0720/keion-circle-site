// 活動報告を作る・変える・公開する道具。写真・動画・YouTube は足すだけで、外すことはできない（外すと、元のファイルも消えるため）。
import { ValidationError } from '@/lib/errors'
import { imagePublicBase, videoPublicBase } from '@/lib/storage-urls'
import { formatPeriod } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import { displayName, tightName } from '@/features/members/members.types'
import { notifyPostPublished } from '@/features/posts/post-notices.service'
import { extractYouTubeId, parsePostInput } from '@/features/posts/posts.logic'
import { EMPTY_REPORT, dropEmptyHeadings, lostLines, replacePeople, reportRows, reportTemplate, type ReportParts } from '@/features/posts/report-template.logic'
import { createPostAsAdmin, getPost, getReportDraft, syncPostVideos, updatePostAsAdmin } from '@/features/posts/posts.service'
import type { PostDetail, PostInput } from '@/features/posts/posts.types'
import { isSameSong } from '@/features/schedule/event-songs.logic'
import { getSchedule } from '@/features/schedule/schedule.service'
import { pickFiles } from '../assistant.files'
import type { Confirmation } from '../assistant.types'
import { findMembersByName } from './member-names'
import { requiredKind } from './schedule.tools'
import { assertStored } from './stored-files'
import { ID_SCHEMA, KIND_SCHEMA, MAIL_WARNING, changedRows, listRow, optionalText, requiredText, textList, type AssistantTool, type ToolContext, type ToolInput } from './tool'

const postPath = (id: string) => `/posts/${id}`
const editPath = (id: string) => `/posts/${id}/edit`

/** 同じ人が2回（「佐藤 健」と「佐藤健」など）渡されても、1人にする */
const memberIds = async (names: string[]) => [...new Set((await findMembersByName(names)).map((member) => member.id))]

async function participantItems(ids: string[]) {
  const names = new Map((await listActiveMembers()).map((m) => [m.id, displayName(m)]))
  return ids.map((id) => ({ key: id, text: names.get(id) ?? '（退会した人）' }))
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

/** 結果に入れる、保存した中身。AI が、渡した内容からの推測で「公開しました」「写真を2枚付けました」と言わなくて済むようにする */
const savedSummary = (post: Pick<PostInput, 'title' | 'images' | 'videoUrls' | 'youtubeUrls'>, published: boolean) => ({ status: published ? '公開済み' : '下書き', title: post.title, photos: post.images.length, videos: videoCount(post) })

/** 会話の中で送ったものは本数だけを、利用者が URL で伝えた YouTube は、そのまま見せる */
const pastedUrls = (ctx: ToolContext, urls: string[]) => urls.filter((url) => !ctx.files.some((file) => file.url === url)).join('\n')

const isSameNames = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n')

async function publishConfirmation(ctx: ToolContext, post: PostInput): Promise<Confirmation> {
  const pasted = pastedUrls(ctx, post.youtubeUrls)
  const schedule = post.source ? await getSchedule(ctx.actor, post.source.kind, post.source.id) : null
  const names = (await participantItems(post.participantIds)).map((item) => tightName(item.text))
  const body = reportRows(post.content)
  const inBody = body.find(({ label }) => label === '参加メンバー')?.value.split('、') ?? []
  // 本文と同じ日時は、2回は出さない（スマホで「実行する」が画面の下へはみ出さないように、短くする）
  const date = schedule?.date ? formatPeriod(schedule.date, schedule.endsAt) : ''
  const isDateInBody = body.some(({ label, value }) => label === '日時' && value === date)
  return {
    title: '活動報告を公開する',
    rows: [
      { label: '予定', value: schedule ? [schedule.title, isDateInBody ? '' : date].filter(Boolean).join('、') : '（なし）' },
      { label: '題名', value: post.title },
      ...body,
      // 本文の名前と同じ顔ぶれなら、2回は出さない
      ...(names.length > 0 && isSameNames(names, inBody) ? [] : [{ label: '登録済みの人', value: names.join('、') || '（なし）', names: true as const }]),
      { label: '写真・動画', value: `${post.images.length}枚・${videoCount(post)}本` },
      ...(pasted ? [{ label: 'YouTube', value: pasted }] : []),
    ],
    photos: post.images,
    warnings: [MAIL_WARNING, '公開すると下書きには戻せません'],
  }
}

/** 名前や曲名の一覧。空のものは除く */
const filledList = (input: ToolInput, name: string) => textList(input, name)?.map((text) => text.trim()).filter(Boolean)

/** 新しい報告の参加者。登録していない人の欄に、登録済みの人の名前が入っていれば、参加者に加える */
async function reportParticipants(input: ToolInput, going: string[]): Promise<string[]> {
  const names = textList(input, 'participants')
  const guests = filledList(input, 'guests') ?? []
  const members = await listActiveMembers()
  const registered = guests.flatMap((name) => {
    const found = members.filter((member) => tightName(displayName(member)) === tightName(name))
    return found.length === 1 ? [found[0].id] : []
  })
  return [...new Set([...(names ? await memberIds(names) : going), ...registered])]
}

/** 新しい報告の、見出しごとの中身 */
async function reportParts(input: ToolInput, base: { parts: ReportParts; participantIds: string[] } | null, participantIds: string[]): Promise<ReportParts> {
  const parts = base?.parts ?? EMPTY_REPORT
  // 出欠から入った人は、名簿に出ない人（前の記録）でも、予定に出ている名前のままにする
  const going = new Map(base?.participantIds.map((id, index) => [id, parts.people[index]]))
  const people = (await participantItems(participantIds)).map(({ key, text }) => going.get(key) ?? text)
  // 課題曲と同じ曲なら、担当も残す。同じ題名の曲が2つあれば、順に当てる
  const rest = [...parts.songs]
  const pick = (title: string) => {
    const at = rest.findIndex((song) => isSameSong(song.title, title))
    return at < 0 ? { title } : rest.splice(at, 1)[0]
  }
  return {
    ...parts,
    date: optionalText(input, 'date') || parts.date,
    place: optionalText(input, 'place') || parts.place,
    people: [...people, ...(filledList(input, 'guests') ?? []).filter((name) => !people.some((own) => tightName(own) === tightName(name)))],
    songs: filledList(input, 'songs')?.map(pick) ?? parts.songs,
    story: optionalText(input, 'story') ?? '',
    next: optionalText(input, 'next_time') ?? '',
  }
}

/** いまの内容に、変えるところを重ねる */
async function mergePost(ctx: ToolContext, current: PostDetail, input: ToolInput) {
  const names = textList(input, 'participants')
  const participantIds = names ? await memberIds(names) : current.participants.map((p) => p.id)
  const added = await pickMedia(ctx, input)
  const newPeople = names && replacePeople(current.content, current.participants.map(displayName), (await participantItems(participantIds)).map((item) => item.text))
  return {
    title: optionalText(input, 'title') ?? current.title,
    // 参加した人だけを変えたときは、本文の名前も合わせる
    content: optionalText(input, 'content') ?? newPeople ?? current.content,
    youtubeUrls: [...current.youtubeUrls, ...added.youtubeUrls],
    videoUrls: [...current.videoUrls, ...added.videoUrls],
    images: [...current.images, ...added.images],
    participantIds,
    status: input.publish === true ? 'published' : current.status,
    sourceKind: current.source?.kind,
    sourceId: current.source?.id,
  }
}

export const postWriteTools: AssistantTool[] = [
  {
    name: 'create_report',
    description:
      '活動報告を作る。本文は、書く画面と同じ見出し（日時・場所・参加メンバー・曲・当日の様子・次回に向けて）で自動で作られる。予定を指定すると、日時・場所・参加した人と、ライブなら課題曲と担当が入る。中身の無い見出しは公開すると消える。publish: true なら公開され、メンバー全員にお知らせメールが届く（実行の前に、画面で利用者の確認が入る）。公開しなければ下書きになり、管理者にしか見えず、メールも飛ばない。',
    properties: {
      schedule_kind: KIND_SCHEMA,
      schedule_id: { type: 'string', description: 'もとになる予定の id' },
      title: { type: 'string', description: '100文字まで。予定を指定するときは省略する（自動で付く）。予定を指定しないときは、同じ形にする（例: 12月20日 自主練 活動報告）' },
      story: { type: 'string', description: '当日の様子。見出しは付けない。日時・場所・参加した人・曲名の一覧は、ほかの見出しに入るので書かない' },
      next_time: { type: 'string', description: '次回に向けて（次までにやること、直したいこと）。見出しは付けない。利用者が話したときだけ入れ、story には重ねて書かない' },
      songs: { type: 'array', items: { type: 'string' }, description: '練習した曲・演奏した曲の題名。ライブで省略すると課題曲が入る（一部だけを並べても、課題曲の担当は残る）。練習では自動で入らない' },
      participants: { ...PARTICIPANTS_SCHEMA, description: '参加したメンバーの名前。予定を指定して省略すると、出欠で「参加」の人が入る' },
      guests: { type: 'array', items: { type: 'string' }, description: 'サイトに登録していない参加者や見学の人のうち、利用者が名前を挙げた人（例: 西村さん（見学））。「参加メンバー」に足す。道具で調べた結果の名前（without_login など）は入れない' },
      date: { type: 'string', description: '開催した日時（例: 2026年12月20日(日) 13:00）。予定を指定して省略すると、予定の日時が入る' },
      place: { type: 'string', description: '開催した場所。予定を指定して省略すると、予定の場所が入る' },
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
      const participantIds = await reportParticipants(input, base?.participantIds ?? [])
      const publishing = input.publish === true
      const raw = {
        title: optionalText(input, 'title') || base?.title,
        content: reportTemplate(await reportParts(input, base, participantIds)),
        ...(await pickMedia(ctx, input)),
        participantIds,
        status: publishing ? 'published' : 'draft',
        sourceKind: source?.kind,
        sourceId: source?.id,
      }
      const post = parsePostInput(raw, { imageBase: imagePublicBase(), videoBase: videoPublicBase() })
      return {
        ...(publishing ? { confirm: await publishConfirmation(ctx, post) } : { also: `活動報告の下書き「${post.title}」を作る` }),
        run: async () => {
          const { id, newlyPublished } = await createPostAsAdmin(actor, raw)
          ctx.defer('post.syncVideos', () => syncPostVideos(id))
          if (newlyPublished) ctx.defer('post.notify', () => notifyPostPublished(actor.id, id, ctx.now))
          return {
            result: { ok: true, id, path: postPath(id), edit_path: editPath(id), ...savedSummary(post, newlyPublished) },
            done: newlyPublished ? { label: `活動報告「${post.title}」を公開しました`, href: postPath(id) } : { label: `下書き「${post.title}」を作りました`, href: editPath(id) },
          }
        },
      }
    },
  },
  {
    name: 'update_post',
    description:
      '活動報告を変える。変える項目だけを指定する。写真・動画・YouTube は足すだけで、外せない。下書きに publish: true を指定すると公開され、メンバー全員にお知らせメールが届く。先に get_post で全文と version を調べる。結果の version は、この保存のあとの値で、続けて変えるときに使える。ただし、続けて content を渡すときは、先に get_post で保存された本文を読み直す（参加メンバーの行と、空の見出しは、保存のときに書き直される）。実行の前に、画面で利用者の確認が入る。',
    properties: {
      id: ID_SCHEMA,
      version: { type: 'string', description: 'get_post の結果にある version をそのまま渡す（読んだあとに、ほかの人が直していないかを確かめるため）' },
      title: { type: 'string' },
      content: { type: 'string', description: '本文の全体。一部だけ直すときも、直さないところを省かずに全体を渡す。見出しと区切り線は、いまの本文の形のまま残す。参加した人だけを変えるときは省略する（本文の「👥 参加メンバー」が、名前を全角の空きで並べた形なら、名前も並べ直される。読点や「 / 」で区切ってあれば content も渡す）' },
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
      const [had, has] = [await participantItems(current.participants.map((p) => p.id)), await participantItems(next.participantIds)]
      const rows = [
        ...changedRows([
          { label: '題名', before: current.title, after: next.title },
          { label: '写真', before: `${current.images.length}枚`, after: `${next.images.length}枚` },
          { label: '動画', before: `${videoCount(current)}本`, after: `${videoCount(next)}本` },
        ]),
        ...listRow('参加者', had, has),
      ]
      const pasted = pastedUrls(ctx, next.youtubeUrls.filter((url) => !current.youtubeUrls.includes(url)))
      if (pasted) rows.push({ label: '足す YouTube', value: pasted })
      // 本文は長いので、前と後を分けて見せる
      if (current.content !== next.content) rows.push({ label: '前の本文', value: current.content || '（なし）' }, { label: '新しい本文', value: next.content || '（なし）' })
      if (rows.length === 0 && !publishing) throw new ValidationError('変わるところがありません')
      const warnings = next.content.length < dropEmptyHeadings(current.content).length / 2 ? ['本文が今の半分より短くなります'] : []
      const published = publishing ? await publishConfirmation(ctx, next) : null
      // 公開の枠は、公開したあとの形だけを見せる。下書きから消えるものは、あるときだけ足す（ほかの人が書いた下書きを、気づかずに削らないように）。
      // 外した参加者の名前は「外れる参加者」に出すので、本文から消える行としては数えない（1人につき1回だけ。同じ名前の曲などは、消える行に残す）
      const gone = current.participants.filter((p) => !next.participantIds.includes(p.id)).map((p) => tightName(displayName(p)))
      const shown = [...gone]
      const lostBody = lostLines(current.content, next.content).filter((line) => {
        const at = shown.indexOf(tightName(line))
        if (at >= 0) shown.splice(at, 1)
        return at < 0
      })
      const lost = [
        { label: '下書きの題名', value: current.title === next.title ? '' : current.title },
        { label: '下書きから消える行', value: lostBody.join('\n') },
        { label: '外れる参加者', value: gone.join('、') },
      ].filter(({ value }) => value)
      return {
        confirm: published
          ? { ...published, rows: [...published.rows, ...lost], warnings: [...(lost.length > 0 ? ['下書きから変わる・消えるものがあります'] : []), ...warnings, ...published.warnings] }
          : {
              title: `活動報告${current.status === 'draft' ? 'の下書き' : ''}「${current.title}」を変更する`,
              rows,
              photos: next.images.filter((url) => !current.images.includes(url)),
              warnings,
            },
        run: async () => {
          const saved = await updatePostAsAdmin(actor, current.id, raw, now, current.version)
          defer('post.syncVideos', () => syncPostVideos(saved.id))
          if (saved.newlyPublished) defer('post.notify', () => notifyPostPublished(actor.id, saved.id, now))
          const result = { ok: true, path: postPath(saved.id), ...savedSummary(next, publishing || current.status === 'published'), version: saved.version }
          return { result, done: { label: `活動報告「${next.title}」を${publishing ? '公開しました' : '変更しました'}`, href: postPath(saved.id) } }
        },
      }
    },
  },
]
