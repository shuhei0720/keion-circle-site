'use client'

import { useId, type KeyboardEvent } from 'react'
import type { PendingQuestion } from '../assistant.client'
import { NONE, choose, pickedLabel, type Question } from '../questions.logic'

/** 選択肢から選んだものと、日付の欄に入れた値（どちらも質問の順） */
export type Chosen = { given: string[][]; picked: string[] }

type Props = {
  question: PendingQuestion
  disabled: boolean
  /** pressed は、選択肢を押して選んだとき（日付を選んでいる途中ではないとき） */
  onChange: (chosen: Chosen, pressed: boolean) => void
}

type FieldProps = {
  question: Question
  chosen: string[]
  /** 日付の欄に入れた値 */
  picked: string
  disabled: boolean
  onChange: (chosen: string[], picked: string, pressed: boolean) => void
}

function QuestionField({ question, chosen, picked, disabled, onChange }: FieldProps) {
  const id = useId()
  const options = [...question.options, ...(question.optional ? [NONE] : [])]
  // カレンダーから足した日。選択肢の続きに並べて、押すと外れるようにする
  const added = chosen.filter((value) => !options.includes(value))
  const label = pickedLabel(picked)
  const canAdd = !disabled && label !== '' && !chosen.includes(label)
  const add = () => onChange(choose(question, chosen, label), '', false)

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter は「足す」にする。そのままだとフォームが送られて、続きの日を足せない
    if (event.key !== 'Enter' || !question.multiple) return
    event.preventDefault()
    if (canAdd) add()
  }
  return (
    <div role="group" aria-labelledby={id} className="chat-question">
      <p id={id}>
        <strong>{question.text}</strong>
        {question.multiple && <span className="meta"> いくつでも</span>}
      </p>
      {options.length + added.length > 0 && (
        <div className="past-choices">
          {[...options, ...added].map((option) => (
            <button key={option} type="button" className="btn" disabled={disabled} aria-pressed={chosen.includes(option)} onClick={() => onChange(choose(question, chosen, option), question.multiple && option !== NONE ? picked : '', true)}>
              {option}
            </button>
          ))}
        </div>
      )}
      {question.picker && (
        <div className="past-choices">
          <label htmlFor={`${id}-pick`}>{question.options.length > 0 ? 'ほかの日' : '日を選ぶ'}</label>
          <input
            id={`${id}-pick`}
            type={question.picker === 'date' ? 'date' : 'datetime-local'}
            value={picked}
            disabled={disabled}
            // 1つだけ選ぶ質問では、選んだ日がそのまま答えになる
            onChange={(event) => onChange(question.multiple ? chosen.filter((value) => value !== NONE) : [], event.target.value, false)}
            onKeyDown={onKeyDown}
          />
          {question.multiple && (
            <button type="button" className="btn" disabled={!canAdd} onClick={add}>
              足す
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** AI からの質問。選択肢のボタンで答える */
export function QuestionFields({ question: { questions, given = [], picked = [] }, disabled, onChange }: Props) {
  return questions.map((question, index) => (
    <QuestionField
      key={question.text}
      question={question}
      chosen={given[index] ?? []}
      picked={picked[index] ?? ''}
      disabled={disabled}
      onChange={(chosen, date, pressed) =>
        onChange({ given: questions.map((_, i) => (i === index ? chosen : (given[i] ?? []))), picked: questions.map((_, i) => (i === index ? date : (picked[i] ?? ''))) }, pressed)
      }
    />
  ))
}
