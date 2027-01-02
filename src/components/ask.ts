import { isDoubleTap, type Press } from './double-tap'

/** 進める前に確かめること。1行目が見出しになる */
export type Question = {
  text: string
  /** 進めるボタンの文字（「削除する」など） */
  yes: string
  /** 進めないほうの文字。「キャンセル」だと、どちらの意味か迷うとき（「回答を取り消しますか？」など）に変える */
  no?: string
}

export const NO = 'キャンセル'

export function splitQuestion(text: string): { title: string; detail: string } {
  const [title, ...rest] = text.split('\n')
  return { title, detail: rest.join('\n') }
}

/**
 * プログラムから、画面の中に窓を出す。ブラウザの confirm と alert は使わない。
 * iPhone の Safari では、窓を止める設定が入ると、何も出さずに「キャンセル」と答え続ける（押しても何も起きないボタンになる）。
 * 送信ボタンの確認には使わない（SubmitButton の confirm。プログラムが届いていなくても出る）
 * @param no 無ければ、知らせるだけの窓になる
 */
function open({ text, yes, no }: Question): Promise<boolean> {
  const { title, detail } = splitQuestion(text)
  const dialog = document.createElement('dialog')
  dialog.className = 'ask'
  // 読み上げで、開いたときに中身まで読まれるようにする
  dialog.setAttribute('role', 'alertdialog')
  dialog.setAttribute('aria-label', title)

  const paragraph = (value: string, className: string) => {
    const element = document.createElement('span')
    element.className = className
    element.textContent = value
    return element
  }
  const button = (label: string, className: string, answer: string) => {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = className
    element.textContent = label
    element.addEventListener('click', ({ timeStamp, clientX, clientY, detail }) => {
      if (!isDoubleTap({ currentTarget: element, timeStamp, clientX, clientY, detail })) dialog.close(answer)
    })
    return element
  }
  const row = document.createElement('span')
  row.className = 'button-row'
  row.append(button(yes, 'btn btn-primary', 'yes'), ...(no ? [button(no, 'btn', '')] : []))
  dialog.append(paragraph(title, 'ask-title'), ...(detail ? [paragraph(detail, 'ask-text')] : []), row)
  document.body.append(dialog)

  return new Promise((resolve) => {
    const cancel = () => dialog.close('')
    // 前のページへ戻ったときは、進めずに閉じる
    window.addEventListener('popstate', cancel)
    dialog.addEventListener('close', () => {
      window.removeEventListener('popstate', cancel)
      dialog.remove()
      resolve(dialog.returnValue === 'yes')
    })
    dialog.showModal()
    // Enter を押し続けても進まないように、進めないほうを選んでおく
    row.querySelector<HTMLButtonElement>('button:last-child')?.focus()
  })
}

/**
 * 進めてよいか確かめる。「キャンセル」と Esc では false
 * @param press 窓を出すきっかけになった、ボタンの onClick。続けて2回押した分が、窓の中のボタンに当たらないようにする
 */
export const ask = (question: Question, press: Press): Promise<boolean> => (isDoubleTap(press) ? Promise.resolve(false) : open({ no: NO, ...question }))

/** いま出ている知らせ。圏外で続けて押したときに、同じ窓を重ねない */
const telling = new Set<string>()

/** 知らせる。読んで「閉じる」を押すまで残る */
export async function tell(text: string): Promise<void> {
  if (telling.has(text)) return
  telling.add(text)
  await open({ text, yes: '閉じる' })
  telling.delete(text)
}
