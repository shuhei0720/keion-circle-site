'use client'

import Link from 'next/link'
import { useSyncExternalStore } from 'react'
import { readOwnAnswer, watchOwnAnswer } from '../own-answer'

type Props = {
  pollId: string
  /** 回答のページ */
  path: string
  /** いまある、登録していない人の回答の ID。消された回答へは案内しない */
  guestIds: string[]
  /** 直す欄を開いているか。開いている間は、新しく答える欄へ戻るボタンにする（続けて別の人が答えられるように） */
  editing: boolean
}

/** 回答の欄へ進むボタン。この端末で答えた人には、自分の回答を直す所へ進むボタンにする */
export function OwnAnswerButton({ pollId, path, guestIds, editing }: Props) {
  const saved = useSyncExternalStore(watchOwnAnswer, () => readOwnAnswer(pollId, Date.now()), () => null)
  const own = !editing && saved !== null && guestIds.includes(saved) ? saved : null
  return (
    <Link href={own ? `${path}?edit=${own}#answer` : `${path}#answer`} className="btn btn-primary">
      {own ? '自分の回答を直す' : '出欠を入力する'}
    </Link>
  )
}
