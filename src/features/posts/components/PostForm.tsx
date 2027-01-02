'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useState, type MouseEvent } from 'react'
import { ask } from '@/components/ask'
import { DISCARD_QUESTION } from '@/components/CancelLink'
import { FormError } from '@/components/FormError'
import { ignoreEnter } from '@/components/ignore-enter'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { PhotoPicker } from '@/features/media/components/PhotoPicker'
import { VideoPicker, type ExistingVideo } from '@/features/media/components/VideoPicker'
import { discardInBatches } from '@/features/media/discard-in-batches'
import { detachNote } from '@/features/youtube/youtube.logic'
import { discardUnsavedMediaAction } from '../posts.actions'
import { extractYouTubeId } from '../posts.logic'
import type { PostSource, PostStatus } from '../posts.types'
import { replacePeople, screenLines } from '../report-template.logic'
import { isWrittenElsewhere, loadUnsavedPost, type UnsavedPlace, type UnsavedPost } from '../unsaved-post'
import { useUnsavedPost } from './useUnsavedPost'
import { VIDEO_DESTINATIONS } from './video-destinations'

type PostFormDefaults = {
  /** 編集のときだけ入る */
  id: string | null
  /** 編集のときだけ入る。画面を開いた時点の版（ほかの人の更新に気づくため） */
  version: string | null
  title: string
  content: string
  /** 手で貼った YouTube の URL（サイトから上げた動画は videos に入る） */
  youtubeUrls: string[]
  images: string[]
  videos: ExistingVideo[]
  participantIds: string[]
  /** いまの状態。新規作成のときは null */
  status: PostStatus | null
  source: PostSource | null
}

type Props = {
  userId: string
  /** 保存されている内容（新しい報告なら空） */
  defaults: PostFormDefaults
  members: PersonRef[]
  /** YouTube との接続。つないでいなければ、動画はサイトの保存先へ送る */
  youtube: 'none' | 'ready' | 'expired'
  /** 「キャンセル」を押したときの戻り先 */
  cancelHref: string
}

type Start = { count: number; texts: number; ready: boolean; unsaved: UnsavedPost | null }

const urlsOf = (videos: ExistingVideo[]) => videos.map((video) => video.url)
const notIn = (saved: string[], urls: string[]) => urls.filter((url) => !saved.includes(url))

/** 活動報告の作成・編集フォーム。書きかけが端末に残っていれば、その続きから始める */
export function PostForm(props: Props) {
  // 開いたままの画面で、ログインしている人が替わったら、作り直す。前の人が書いた分を、次の人の書きかけにしない
  return <ResumableForm key={props.userId} {...props} />
}

function ResumableForm(props: Props) {
  const { userId, defaults } = props
  const { id: postId, version, source } = defaults
  const target = postId ?? (source ? `${source.kind}-${source.id}` : 'new')
  const place = useMemo(() => ({ userId, target, version }), [userId, target, version])
  // count はフォームを丸ごと、texts は文の欄だけを作り直すたびに増やす
  const [start, setStart] = useState<Start>({ count: 0, texts: 0, ready: false, unsaved: null })
  useEffect(() => {
    // 端末に残したものは、サーバーでは分からない。画面が動きはじめてから読む
    const timer = setTimeout(() => {
      const unsaved = loadUnsavedPost(place, Date.now())
      // はじめの1回は、丸ごとは作り直さない。写真を選ぶ画面を開いていると、その欄が無くなり、選んだものが届かない
      setStart(({ count, texts, ready }) => ({ count: unsaved && ready ? count + 1 : count, texts: unsaved && !ready ? texts + 1 : texts, ready: true, unsaved }))
    })
    return () => clearTimeout(timer)
  }, [place])

  return (
    <PostFields
      key={start.count}
      {...props}
      place={place}
      texts={start.texts}
      ready={start.ready}
      unsaved={start.unsaved}
      onStartOver={() => setStart((current) => ({ ...current, count: current.count + 1, unsaved: null }))}
    />
  )
}

type FieldsProps = Omit<Props, 'userId'> & {
  place: UnsavedPlace
  /** 文の欄の key。続きを出すときに変わる */
  texts: number
  /** 端末の書きかけを読み終えたか */
  ready: boolean
  /** 続きから始めるときの、書きかけの内容 */
  unsaved: UnsavedPost | null
  onStartOver: () => void
}

function PostFields({ defaults: before, place, texts, ready, unsaved, onStartOver, members, youtube, cancelHref }: FieldsProps) {
  // 選べる人だけにそろえる。選べない人が混ざると、何も変えていなくても書きかけに見える
  const saved = { ...before, participantIds: before.participantIds.filter((id) => members.some((member) => member.id === id)) }
  const defaults = unsaved ? { ...saved, ...unsaved } : saved
  const [photosPending, setPhotosPending] = useState(0)
  const [videosPending, setVideosPending] = useState(0)
  const router = useRouter()
  const selectable = () => new Set(defaults.participantIds.filter((id) => members.some((member) => member.id === id)))
  const [checked, setChecked] = useState(selectable)
  const [shown, setShown] = useState(unsaved !== null)
  if (unsaved && !shown) {
    setShown(true)
    setChecked(selectable())
  }
  const busy = photosPending + videosPending > 0
  const published = defaults.status === 'published'
  const { state, form, saving, written, keep, finish } = useUnsavedPost({ place, ready, saved, resumed: unsaved !== null, sending: photosPending + videosPending })
  // 送ったのに使わなかった写真・動画を、保存先に残さない。同じ書きかけをほかのタブで開いていれば、そちらで使うので残す。
  // 保存を送っている途中も残す。片付けが保存より先に済むと、公開した報告の写真が無くなる
  const discardMedia = useCallback(
    async (urls: string[]) => {
      if (urls.length > 0 && !saving && !(await isWrittenElsewhere(place))) discardInBatches(discardUnsavedMediaAction, urls)
    },
    [place, saving],
  )
  const onDiscard = useCallback((url: string) => void discardMedia([url]), [discardMedia])

  /** 参加メンバーを選び直す。本文の「参加メンバー」の名前も合わせる */
  function choose(next: Set<string>) {
    setChecked(next)
    const body = form.ref.current?.querySelector<HTMLTextAreaElement>('textarea[name="content"]')
    if (!body) return
    const names = (ids: Set<string>) => members.filter((member) => ids.has(member.id)).map(displayName)
    body.value = replacePeople(body.value, names(checked), names(next)) ?? body.value
  }
  // 遅い回線では、画面の準備が終わる前に選べる。React はそれを取り込まないので、最初に1度だけ読む
  const { ref: formRef } = form
  const readChecked = useEffectEvent(() => {
    const now = new Set(new FormData(formRef.current!).getAll('participantIds').map(String))
    if (now.size !== checked.size || [...now].some((id) => !checked.has(id))) choose(now)
  })
  useLayoutEffect(() => readChecked(), [])
  const toggle = (id: string, on: boolean) => choose(new Set(on ? [...checked, id] : [...checked].filter((other) => other !== id)))

  /** 書きかけを、送った写真・動画ごと消す */
  function discard() {
    const post = written()
    finish()
    if (post) void discardMedia([...notIn(saved.images, post.images), ...notIn(urlsOf(saved.videos), urlsOf(post.videos))])
  }

  async function cancel(event: MouseEvent) {
    // 新しいタブで開くときは、この画面が残る
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    // 送っている途中は聞かない（聞いている間に保存が済んで、移った先に窓が残る）。保存できれば、書きかけも消える
    if (saving || !written()) return keep()
    event.preventDefault()
    if (!(await ask(DISCARD_QUESTION, event))) return
    discard()
    router.push(cancelHref)
  }

  async function startOver(event: MouseEvent) {
    if (!(await ask(saved.id ? { text: '書きかけを消して、保存した内容に戻しますか？', yes: '戻す' } : { text: '書きかけを消しますか？', yes: '消す' }, event))) return
    discard()
    onStartOver()
  }

  return (
    <form {...form} onKeyDown={ignoreEnter}>
      {unsaved && (
        <p className="note" role="status">
          書きかけの続きです。
          <button type="button" className="linklike" onClick={startOver}>
            {saved.id ? '保存した内容に戻す' : '最初から書く'}
          </button>
        </p>
      )}
      <FormError message={state.error} />
      {/* 名前を "id" にしない。form.id が隠し項目に置き換わり、押したボタンの値（公開か下書きか）が送られなくなる */}
      {defaults.id && <input type="hidden" name="targetId" value={defaults.id} />}
      {defaults.version && <input type="hidden" name="baseVersion" value={defaults.version} />}
      {defaults.source && (
        <>
          <input type="hidden" name="sourceKind" value={defaults.source.kind} />
          <input type="hidden" name="sourceId" value={defaults.source.id} />
        </>
      )}

      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="post-title">題名</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input key={texts} id="post-title" name="title" type="text" required maxLength={100} defaultValue={defaults.title} />
            </td>
          </tr>
          <tr>
            <th scope="row">参加メンバー</th>
            <td>
              <p className="hint" style={{ marginBottom: 6 }}>
                {checked.size}名を選択中
                <span className="sep">|</span>
                <button type="button" className="linklike" onClick={() => choose(new Set(members.map((m) => m.id)))}>
                  全員を選ぶ
                </button>
                <span className="sep">|</span>
                <button type="button" className="linklike" onClick={() => choose(new Set())}>
                  すべて外す
                </button>
              </p>
              <div className="check-grid">
                {members.map((member) => (
                  <label key={member.id} className="check">
                    <input type="checkbox" name="participantIds" value={member.id} checked={checked.has(member.id)} onChange={(event) => toggle(member.id, event.target.checked)} />
                    <span>{displayName(member)}</span>
                  </label>
                ))}
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="post-content">本文</label>
            </th>
            <td>
              <TextArea key={texts} id="post-content" name="content" rows={Math.max(12, screenLines(defaults.content))} maxLength={20000} defaultValue={defaults.content} />
              <span className="hint">URL はリンクになります。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">写真</th>
            <td>
              <PhotoPicker name="images" defaultUrls={defaults.images} unsavedUrls={notIn(saved.images, defaults.images)} resumed={unsaved !== null} onPendingChange={setPhotosPending} onDiscard={onDiscard} />
            </td>
          </tr>
          <tr>
            <th scope="row">動画</th>
            <td>
              <VideoPicker
                destination={youtube === 'expired' ? null : VIDEO_DESTINATIONS[youtube === 'ready' ? 'youtube' : 'site']}
                defaultVideos={defaults.videos}
                unsavedUrls={notIn(urlsOf(saved.videos), urlsOf(defaults.videos))}
                resumed={unsaved !== null}
                onPendingChange={setVideosPending}
                onDiscard={onDiscard}
              />
              {saved.videos.length > 0 && (
                <span className="hint">{detachNote(youtube, saved.videos.some((video) => extractYouTubeId(video.url) !== null))}</span>
              )}
              {youtube === 'expired' && (
                <p className="note-error">
                  YouTube との接続が切れているため、動画を上げられません。サイト管理者が「<Link href="/posts/videos">動画の管理</Link>」でつなぎ直してください。
                </p>
              )}
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="post-youtube">YouTube の URL</label>
            </th>
            <td>
              <TextArea key={texts} id="post-youtube" name="youtubeUrls" rows={2} defaultValue={defaults.youtubeUrls.join('\n')} placeholder="https://www.youtube.com/watch?v=..." />
              <span className="hint">すでに YouTube にある動画（1行に1つ）</span>
            </td>
          </tr>
        </tbody>
      </table>

      {busy && (
        <p className="note" role="status">
          写真・動画の送信が終わるまで保存できません。
        </p>
      )}
      <div className="button-row">
        {/* 公開は取り消せず、押すとすぐメールが出るので、隣の「下書き保存」との押しまちがいを確かめる */}
        <SubmitButton className="btn btn-primary" name="intent" value="publish" pendingLabel="保存中…" disabled={busy} confirm={published ? undefined : { text: '公開しますか？\nメンバーにお知らせメールが届きます。', yes: '公開する' }}>
          {published ? '更新する' : '公開する'}
        </SubmitButton>
        {!published && (
          <SubmitButton name="intent" value="draft" pendingLabel="保存中…" disabled={busy}>
            下書き保存
          </SubmitButton>
        )}
        <Link href={cancelHref} onClick={cancel}>
          キャンセル
        </Link>
      </div>
      {!published && <p className="meta">公開するとメンバーにお知らせメールが届きます。下書きは管理者にだけ見えます。</p>}
    </form>
  )
}
