// フォームの、もとの値から変えた欄を読む・入れ直す。入力の途中の内容を端末に残すのに使う（src/components/KeepInput.tsx）。

/** 変えた欄。もとの値も一緒に持ち、離れている間にもとの値が変わった欄を見分ける */
export type ChangedFields = Record<string, { was: string; now: string }>

type Field = {
  was: string
  now: string
  element: Element
  put: (value: string) => void
  /** もとの値が、ほかの人の操作で変わる欄か */
  isPinned: boolean
}

/** 端末に残さない欄（パスワード・ファイル）と、人が入れない欄 */
const SKIPPED = ['hidden', 'password', 'file', 'submit', 'button', 'reset', 'image']
/** 何も選んでいない欄。値が空の選択肢（懇親会の「未定」）と分ける */
const NONE = ''
const chosenMark = (value: string) => `=${value}`

const isPinned = (element: Element) => element.hasAttribute('data-pinned')

/** 日付・時刻の欄 */
const PICKERS = ['date', 'time', 'datetime-local']

function valueField(element: HTMLInputElement | HTMLTextAreaElement, was: string): Field {
  return {
    was,
    now: element.value,
    element,
    put: (value) => {
      const { type } = element
      // 日付・時刻の欄は、値を空にするだけだと、Mac の Safari が「正しくない入力」とみなして、フォームの送信を止める
      // （https://bugs.webkit.org/show_bug.cgi?id=269641）。種類を一度替えると、欄の中が作り直されて直る
      const isEmptied = element instanceof HTMLInputElement && PICKERS.includes(type) && value === ''
      if (isEmptied) element.type = 'text'
      element.value = value
      if (isEmptied) element.type = type
    },
    isPinned: isPinned(element),
  }
}

function radioField(element: HTMLInputElement, group: HTMLInputElement[]): Field {
  const mark = (radio: HTMLInputElement | undefined) => (radio ? chosenMark(radio.value) : NONE)
  return {
    was: mark(group.find((radio) => radio.defaultChecked)),
    now: mark(group.find((radio) => radio.checked)),
    element,
    put: (value) => {
      const chosen = group.find((radio) => mark(radio) === value)
      if (!chosen) return
      // 外れる方にも書く。書かないと、React は外れたことに気づかず、あとで押しても onChange が届かない
      for (const radio of group) radio.checked = radio === chosen
    },
    isPinned: isPinned(element),
  }
}

function selectField(element: HTMLSelectElement): Field {
  const options = [...element.options]
  return {
    was: (options.find((option) => option.defaultSelected) ?? options[0])?.value ?? NONE,
    now: element.value,
    element,
    // 無くなった選択肢を入れると、どれも選んでいない欄になる
    put: (value) => options.some((option) => option.value === value) && (element.value = value),
    isPinned: isPinned(element),
  }
}

function checkField(element: HTMLInputElement): Field {
  const mark = (checked: boolean) => (checked ? chosenMark(element.value) : NONE)
  return { was: mark(element.defaultChecked), now: mark(element.checked), element, put: (value) => (element.checked = value !== NONE), isPinned: isPinned(element) }
}

/**
 * フォームの欄を、名前ごとに読む（ラジオは1つのまとまり、チェックは1つずつ）。
 * - `data-keep="名前"` を付けた欄は、空をもとの値とみなす（画面の状態で動く欄は、もとの値が分からないため）。`data-keep="off"` は読まない
 * - `data-pinned` は、もとの値がほかの人の操作で変わる欄に付ける（いちばん集まれる日、票の多い曲など）。触っていなくても残す
 * - `data-was` は、画面の準備の間だけ TextArea が付ける、もとの文（準備の前に打つと、defaultValue は打った文になる）
 */
function fieldsOf(form: HTMLFormElement): Map<string, Field> {
  const fields = new Map<string, Field>()
  const elements = [...form.elements]
  for (const element of elements) {
    const [name, keep] = [element.getAttribute('name'), element.getAttribute('data-keep')]
    if (keep === 'off') continue
    if (keep && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) fields.set(`#${keep}`, valueField(element, ''))
    else if (!name) continue
    else if (element instanceof HTMLSelectElement) fields.set(name, selectField(element))
    else if (element instanceof HTMLTextAreaElement) fields.set(name, valueField(element, element.getAttribute('data-was') ?? element.defaultValue))
    else if (!(element instanceof HTMLInputElement) || SKIPPED.includes(element.type) || fields.has(name)) continue
    else if (element.type === 'radio') fields.set(name, radioField(element, elements.filter((other) => other instanceof HTMLInputElement && other.type === 'radio' && other.name === name) as HTMLInputElement[]))
    else if (element.type === 'checkbox') fields.set(`${name}${chosenMark(element.value)}`, checkField(element))
    else fields.set(name, valueField(element, element.defaultValue))
  }
  return fields
}

/** 変えた欄と、`data-pinned` の欄。1つも変えていなければ null */
export function readChanged(form: HTMLFormElement): ChangedFields | null {
  const fields = [...fieldsOf(form)]
  if (fields.every(([, { was, now }]) => was === now)) return null
  return Object.fromEntries(fields.filter(([, { was, now, isPinned }]) => isPinned || was !== now).map(([key, { was, now }]) => [key, { was, now }]))
}

/**
 * 変えた欄を入れ直す。いま変えてある欄（画面の準備の前に打った分）には入れない。
 * `data-pinned` の欄は、もとの値が変わっていても、離れたときの選び方に戻す（そのあとに増えたものは、選ばない）。
 * @param sameSource もとの値が変わっていないと分かっているか（版が同じ）。分からなければ、もとの値が残したときと違う欄にも入れない
 */
export function putChanged(form: HTMLFormElement, changed: ChangedFields, sameSource: boolean): void {
  for (const [key, field] of fieldsOf(form)) {
    const kept = Object.hasOwn(changed, key) ? changed[key] : field.isPinned ? { was: field.was, now: NONE } : undefined
    if (!kept || field.now !== field.was || kept.now === field.now) continue
    if (!field.isPinned && !sameSource && kept.was !== field.was) continue
    field.put(kept.now)
    // 閉じた中に入ったままだと、続きがあることに気づかない
    field.element.closest('details')?.setAttribute('open', '')
  }
}
