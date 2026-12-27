import { nextBlank } from '../assistant.logic'

/** 入力欄へ移り、次に書き換えるところ（〇〇）を選んだ状態にする。無ければ、文の終わりに置く */
export function focusBlank(input: HTMLTextAreaElement | null, from = 0): void {
  if (!input) return
  input.focus()
  const { start, end } = nextBlank(input.value, from) ?? { start: input.value.length, end: input.value.length }
  input.setSelectionRange(start, end)
  // iPhone の Safari は、入力欄へ移っただけでは、そこまで画面を動かさないことがある
  input.scrollIntoView({ block: 'nearest' })
}
