// 日付・時刻の欄（選ぶ画面で入れる欄）を、空に戻す。

const PICKERS = ['date', 'time', 'datetime-local']

/** 選ぶ画面で入れる、日付・時刻の欄か */
export const isPicker = (field: Element): field is HTMLInputElement => field instanceof HTMLInputElement && PICKERS.includes(field.type)

/**
 * 日付・時刻の欄を空にする。値を空にするだけだと、Mac の Safari は「正しくない入力」とみなして、フォームの送信を止める
 * （https://bugs.webkit.org/show_bug.cgi?id=269641）。種類を一度替えると、欄の中が作り直されて直る
 */
export function emptyPicker(field: HTMLInputElement): void {
  const { type } = field
  field.type = 'text'
  field.value = ''
  field.type = type
}
