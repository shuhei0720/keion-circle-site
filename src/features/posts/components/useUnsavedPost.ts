'use client'

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useFormAction } from '@/components/useFormAction'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { savePostAction } from '../posts.actions'
import { isSavedPage, markWriting, removeUnsavedPost, saveUnsavedPost, type UnsavedPlace, type UnsavedPost } from '../unsaved-post'

const QUIET_MS = 400

type Options = {
  place: UnsavedPlace
  /** 端末の書きかけを読み終えたか。その前に打った分で、読む前の書きかけを上書きしない */
  ready: boolean
  /** 保存されている内容。これと同じなら、書きかけとして残さない */
  saved: UnsavedPost
  /** 書きかけの続きから始めたか。端末を読み終えてから決まる */
  resumed: boolean
  /** 送り終えていない写真と動画の数。1つ終わるたびに残す */
  sending: number
}

/** フォームのいまの中身 */
function readForm(form: HTMLFormElement, saved: UnsavedPost): UnsavedPost {
  const data = new FormData(form)
  const texts = (name: string) => data.getAll(name).filter((value): value is string => typeof value === 'string')
  // サイトから上げた動画は隠し項目に、手で貼った YouTube の URL は同じ名前の入力欄に入っている
  const videos = [...form.querySelectorAll<HTMLInputElement>('input[type="hidden"][name="youtubeUrls"], input[type="hidden"][name="videoUrls"]')]
  return {
    title: texts('title')[0] ?? '',
    content: texts('content')[0] ?? '',
    youtubeUrls: (form.querySelector<HTMLTextAreaElement>('textarea[name="youtubeUrls"]')?.value ?? '').split('\n').filter((line) => line.trim()),
    images: texts('images'),
    videos: videos.map(({ name, value }) => ({ name, url: value, posterUrl: saved.videos.find((video) => video.url === value)?.posterUrl ?? null })),
    participantIds: texts('participantIds'),
  }
}

const fingerprint = (post: UnsavedPost) =>
  JSON.stringify([post.title, post.content.replace(/\r\n/g, '\n'), post.youtubeUrls, post.images, post.videos.map((video) => video.url), [...post.participantIds].sort()])

/**
 * 報告の保存。書いている途中の内容を、手が止まるたびと、画面が隠れたときに端末へ残す（スマホの Safari は、裏にいる間にページを閉じることがある）。
 * 保存できたら消す。
 */
export function useUnsavedPost({ place, ready, saved, resumed, sending }: Options) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stopped = useRef(false)
  /** この画面の書きかけが、端末に残っているか。ほかのタブが残したものを消さないために見る */
  const kept = useRef(false)
  // 画面が作り直されるたびに変わる値を、下の処理から読めるようにする
  const latest = useRef({ place, ready, saved })
  useEffect(() => {
    latest.current = { place, ready, saved }
  })
  useEffect(() => {
    if (resumed) kept.current = true
  }, [resumed])

  /** 書きかけを消し、これより後は残さない */
  const finish = useCallback(() => {
    stopped.current = true
    removeUnsavedPost(latest.current.place)
  }, [])
  const [state, { ref: formRef, action, onSubmit }, saving] = useFormAction(savePostAction, EMPTY_FORM_STATE, {
    onRedirect: (path) => {
      // ログインが切れていて、ログインの画面へ移るときは残す
      if (isSavedPage(path, latest.current.place)) finish()
    },
  })

  /** 保存していない内容。保存した内容と同じなら null */
  const written = useCallback(() => {
    if (!formRef.current) return null
    const { saved: before } = latest.current
    const post = readForm(formRef.current, before)
    return fingerprint(post) === fingerprint(before) ? null : post
  }, [formRef])

  const keep = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (stopped.current || !latest.current.ready || !formRef.current) return
    const post = written()
    if (post) saveUnsavedPost(latest.current.place, post, Date.now())
    else if (kept.current) removeUnsavedPost(latest.current.place)
    kept.current = post !== null
  }, [formRef, written])
  const keepSoon = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(keep, QUIET_MS)
  }, [keep])

  const before = useRef(sending)
  useEffect(() => {
    if (sending < before.current) keepSoon()
    before.current = sending
  }, [sending, keepSoon])

  // まだ残していない分を、画面が隠れたときと、ほかのページへ移るときに残す（フォームが外れる前に読むので、useLayoutEffect）
  useLayoutEffect(() => {
    const keepNow = () => {
      if (timer.current !== undefined) keep()
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') keepNow()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      keepNow()
    }
  }, [keep])

  useEffect(() => markWriting(place), [place])

  return {
    state,
    form: { ref: formRef, action, onSubmit, onInput: keepSoon, onClick: keepSoon, onSubmitCapture: keep },
    /** 保存を送ってから、返事が届くまで */
    saving,
    written,
    keep,
    finish,
  }
}
