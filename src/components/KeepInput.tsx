'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { Fragment, createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import { putChanged, readChanged } from '@/lib/changed-fields'
import { loadUnsavedInput, removeUnsavedInput, saveUnsavedInput, type InputPlace } from '@/lib/unsaved-input'
import { ask } from './ask'

const QUIET_MS = 400

/** 続きから始めたときの知らせ。new = 新しく作る、edit = 保存した内容を直す、unsent = 答えや票を送る */
const NOTICES = {
  new: { text: '入力の続きです。', undo: '最初から入れる', question: { text: '入力した内容を消しますか？', yes: '消す' } },
  edit: { text: '入力の続きです。', undo: '元に戻す', question: { text: '入力した内容を消して、元に戻しますか？', yes: '元に戻す' } },
  unsent: { text: '入力の続きです。まだ送っていません。', undo: '元に戻す', question: { text: '入力した内容を消して、元に戻しますか？', yes: '元に戻す' } },
}

const KeepContext = createContext({ finish: () => {}, keeps: (_form: HTMLFormElement): boolean => false, written: (): boolean => false })
/**
 * finish は、送り終えたときと、取りやめたときに呼ぶ。端末に残した続きを消す。
 * keeps は、続きを残しているフォームなら true。包んだ中には、別に送るフォームもある（曲の票の中の、担当を足すフォーム）
 * written は、開いたときから変えた欄があれば true（「キャンセル」で消す前に確かめるのに使う）
 */
export const useKeepInput = () => useContext(KeepContext)

/** 入力が途中か。finished は、消したあと。次に打つまで、書き戻さない */
type Progress = 'untouched' | 'touched' | 'finished'

type Props = {
  /** ページの中で、どのフォームか */
  name: string
  /** ログインしていなければ null */
  userId: string | null
  /** 端末に残すときの、ページの名前。URL に鍵が入るページでだけ渡す。無ければ、URL のパスと検索部分 */
  page?: string
  /** 無ければ、知らせずに続きを入れる（欄が1つで、見れば分かるもの） */
  notice?: keyof typeof NOTICES
  /** 中にフォームがいくつもあるとき、残すものの id。無ければ、はじめのフォーム */
  formId?: string
  children: ReactNode
}

/**
 * フォームを包むと、入力の途中の内容がこの端末に残り、画面が読み直されても続きから入れられる。
 * スマホは、電話やほかのアプリへ移っている間に、画面を閉じて読み直すことがある
 */
export function KeepInput(props: Props) {
  // 開いたままの画面で、ログインしている人が替わったら、欄ごと作り直す。前の人が書いた分を、次の人の続きにしない
  return <KeptForm key={props.userId ?? 'guest'} {...props} />
}

function KeptForm({ name, userId, page: pageName, notice, formId, children }: Props) {
  // count は、フォームを作り直すたびに増やす
  const [{ count, resumed }, setStart] = useState({ count: 0, resumed: false })
  const top = useRef<HTMLSpanElement>(null)
  const progress = useRef<Progress>('untouched')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const url = `${usePathname()}?${useSearchParams()}`
  const page = pageName ?? url
  const place = useMemo<InputPlace>(() => ({ userId, page, form: name }), [userId, page, name])
  /** 端末に残した所 */
  const kept = useRef<InputPlace>(place)

  const findForm = useCallback(() => (formId ? (document.getElementById(formId) as HTMLFormElement | null) : (top.current?.parentElement?.querySelector('form') ?? null)), [formId])

  const keepNow = useCallback(() => {
    clearTimeout(timer.current)
    const form = findForm()
    if (!form || progress.current !== 'touched') return
    if (kept.current !== place) removeUnsavedInput(kept.current)
    kept.current = place
    const fields = readChanged(form)
    if (fields) saveUnsavedInput(place, { version: versionOf(form), fields }, Date.now())
    else removeUnsavedInput(place)
  }, [findForm, place])
  const keepSoon = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(keepNow, QUIET_MS)
  }, [keepNow])

  /** 端末に残した続きを消す */
  const forget = useCallback((next: Progress) => {
    clearTimeout(timer.current)
    progress.current = next
    removeUnsavedInput(kept.current)
  }, [])
  const context = useMemo(
    () => ({
      finish: () => forget('finished'),
      keeps: (form: HTMLFormElement) => form === findForm(),
      written: () => {
        const form = findForm()
        return form !== null && readChanged(form) !== null
      },
    }),
    [forget, findForm]
  )

  function touch() {
    progress.current = 'touched'
    keepSoon()
  }
  /** 欄に入れるボタン（「全部 ○」など）は、打ったことにならないので、押したときも残す */
  const press = () => progress.current !== 'finished' && touch()

  /** 送り終えて、同じ画面で欄が元に戻った */
  function onReset(event: FormEvent) {
    if (event.target !== findForm()) return
    forget('untouched')
    setStart((start) => ({ ...start, resumed: false }))
  }

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && keepNow()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', keepNow)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', keepNow)
    }
  }, [keepNow])
  useLayoutEffect(() => {
    // もとにする予定を選び直すと、フォームはそのままで、ページの検索部分だけが変わる。新しいページの分として残し直す
    keepSoon()
    // サイトの中のほかのページへ移るときは、欄が画面から外れる前に読む
    return keepNow
  }, [keepSoon, keepNow])

  function resume() {
    const form = findForm()
    if (!form) return
    const typed = JSON.stringify(readChanged(form))
    const saved = loadUnsavedInput(place, versionOf(form), Date.now())
    if (saved) putChanged(form, saved.fields, saved.version !== null)
    const now = readChanged(form)
    // 画面の準備が終わる前に打った分も、入力の途中とみなす
    if (now) progress.current = 'touched'
    if (JSON.stringify(now) !== typed) setStart((start) => ({ ...start, resumed: true }))
  }

  async function startOver(event: MouseEvent) {
    if (!(await ask(NOTICES[notice!].question, event))) return
    forget('untouched')
    setStart((start) => ({ count: start.count + 1, resumed: false }))
  }

  return (
    <KeepContext value={context}>
      <div style={{ display: 'contents' }} onChange={touch} onClick={press} onSubmit={press} onReset={onReset}>
        <First ref={top} onReady={resume} />
        {resumed && notice && (
          <p className="note" role="status">
            {NOTICES[notice].text}
            <button type="button" className="linklike" onClick={startOver}>
              {NOTICES[notice].undo}
            </button>
          </p>
        )}
        <Fragment key={count}>{children}</Fragment>
      </div>
    </KeepContext>
  )
}

/** 編集のフォームが持つ、開いたときの版 */
const versionOf = (form: HTMLFormElement) => form.querySelector<HTMLInputElement>('input[name="baseVersion"]')?.value ?? null

/**
 * フォームより前に置く、見えない印。画面の準備は、並んだ部品の上から順に行われる。
 * ここで欄に続きを入れておくと、準備のときに欄を読む部品（課題曲・場所など）が、そのまま続きから始まる
 */
function First({ ref, onReady }: { ref: React.RefObject<HTMLSpanElement | null>; onReady: () => void }) {
  const start = useEffectEvent(onReady)
  useLayoutEffect(() => start(), [])
  return <span ref={ref} hidden />
}
