'use client'

import { useId, type KeyboardEvent } from 'react'
import type { PendingQuestion } from '../assistant.client'
import { MAX_TYPED_CHARS, NONE, asksForFiles, choose, hasChoices, hasOwnFields, pickedLabel, type Question } from '../questions.logic'

/** 質問1つへの答え。chosen は選択肢から選んだもの、picked は日付の欄に入れた値、typed は書いたもの */
type Draft = { chosen: string[]; picked: string; typed: string }

/** 答えている途中のもの（どれも質問の順） */
export type Chosen = Required<Pick<PendingQuestion, 'given' | 'picked' | 'typed'>>

type Props = {
  question: PendingQuestion
  disabled: boolean
  /** pressed は、選択肢を押して選んだとき（日付を選んでいる途中や、書いている途中ではないとき） */
  onChange: (chosen: Chosen, pressed: boolean) => void
}

type FieldProps = {
  question: Question
  draft: Draft
  /** 質問が1つだけか */
  alone: boolean
  /** 書く欄を出すか */
  writable: boolean
  disabled: boolean
  onChange: (draft: Draft, pressed: boolean) => void
}

function QuestionField({ question, draft: { chosen, picked, typed }, alone, writable, disabled, onChange }: FieldProps) {
  const id = useId()
  const { multiple } = question
  const options = [...question.options, ...(question.optional ? [NONE] : [])]
  // カレンダーから足した日。選択肢の続きに並べて、押すと外れるようにする
  const added = chosen.filter((value) => !options.includes(value))
  const label = pickedLabel(picked)
  const canAdd = !disabled && label !== '' && !chosen.includes(label)
  const add = () => onChange({ chosen: choose(question, chosen, label), picked: '', typed }, false)
  const notes = [question.optional ? '任意' : '', multiple ? 'いくつでも' : ''].filter(Boolean).join('・')

  /** 選択肢を押した。1つだけ選ぶ質問と「なし」では、それだけが答えになる */
  function press(option: string) {
    const only = !multiple || option === NONE
    onChange({ chosen: choose(question, chosen, option), picked: only ? '' : picked, typed: only ? '' : typed }, true)
  }

  /** 日付を選んだか、答えを書いた。1つだけ選ぶ質問では、それだけが答えになる */
  function enter(next: { picked: string } | { typed: string }) {
    onChange({ chosen: multiple ? chosen.filter((value) => value !== NONE) : [], picked: multiple ? picked : '', typed: multiple ? typed : '', ...next }, false)
  }

  function onDateKey(event: KeyboardEvent<HTMLInputElement>) {
    // Enter は「足す」にする。そのままだとフォームが送られて、続きの日を足せない
    if (event.key !== 'Enter' || !multiple) return
    event.preventDefault()
    if (canAdd) add()
  }

  function onTypedKey(event: KeyboardEvent<HTMLInputElement>) {
    // 質問が続くときは、Enter で送らない。残りの質問に答える前に送られてしまう
    if (event.key === 'Enter' && !alone) event.preventDefault()
  }

  const hint = hasChoices(question) ? 'ほかの答えを書く' : '答えを書く'
  const box = { id: `${id}-typed`, value: typed, disabled, maxLength: MAX_TYPED_CHARS, placeholder: hint }
  return (
    <div role="group" aria-labelledby={id} className="chat-question">
      <p id={id}>
        <strong>{question.text}</strong>
        {notes && <span className="meta"> {notes}</span>}
      </p>
      {options.length + added.length > 0 && (
        <div className="past-choices">
          {[...options, ...added].map((option) => (
            <button key={option} type="button" className="btn" disabled={disabled} aria-pressed={chosen.includes(option)} onClick={() => press(option)}>
              {option}
            </button>
          ))}
        </div>
      )}
      {question.picker && (
        <div className="past-choices">
          <label htmlFor={`${id}-pick`}>{question.options.length > 0 ? 'ほかの日' : '日を選ぶ'}</label>
          <input id={`${id}-pick`} type={question.picker === 'date' ? 'date' : 'datetime-local'} value={picked} disabled={disabled} onChange={(event) => enter({ picked: event.target.value })} onKeyDown={onDateKey} />
          {multiple && (
            <button type="button" className="btn" disabled={!canAdd} onClick={add}>
              足す
            </button>
          )}
        </div>
      )}
      {writable && (
        <>
          <label htmlFor={box.id} className="sr-only">
            {question.text} {hint}
          </label>
          {hasChoices(question) || asksForFiles([question]) ? (
            <input type="text" {...box} onChange={(event) => enter({ typed: event.target.value })} onKeyDown={onTypedKey} />
          ) : (
            <textarea rows={3} {...box} onChange={(event) => enter({ typed: event.target.value })} />
          )}
        </>
      )}
    </div>
  )
}

/** AI からの質問。選択肢のボタンを押すか、書いて答える */
export function QuestionFields({ question: { questions, given = [], picked = [], typed = [] }, disabled, onChange }: Props) {
  const drafts = questions.map((_, index): Draft => ({ chosen: given[index] ?? [], picked: picked[index] ?? '', typed: typed[index] ?? '' }))
  return questions.map((question, index) => (
    <QuestionField
      key={question.text}
      question={question}
      draft={drafts[index]}
      alone={questions.length === 1}
      writable={hasOwnFields(questions)}
      disabled={disabled}
      onChange={(draft, pressed) => {
        const next = drafts.map((before, i) => (i === index ? draft : before))
        onChange({ given: next.map(({ chosen }) => chosen), picked: next.map((item) => item.picked), typed: next.map((item) => item.typed) }, pressed)
      }}
    />
  ))
}
