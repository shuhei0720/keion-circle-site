/** @jest-environment jsdom */
import { putChanged, readChanged } from '../changed-fields'

/** 試しのフォーム。題名・説明・種類（選ぶ欄）・懇親会（ラジオ）・参加者（チェック）と、送らない印付きの欄 */
function buildForm({ title = '練習', kind = 'live', party = '' as string | null, checked = ['u1'], rows = '' } = {}): HTMLFormElement {
  const radio = (value: string) => `<input type="radio" name="party" value="${value}"${party === value ? ' checked' : ''}>`
  const box = (value: string) => `<input type="checkbox" name="people" value="${value}"${checked.includes(value) ? ' checked' : ''}>`
  document.body.innerHTML = `
    <form id="f">
      <input name="title" value="${title}">
      <details><summary>くわしく</summary><textarea name="note">はじめ</textarea></details>
      <select name="kind"><option value="practice">練習</option><option value="live"${kind === 'live' ? ' selected' : ''}>ライブ</option></select>
      ${radio('yes')}${radio('no')}${radio('')}
      ${box('u1')}${box('u2')}
      <input type="hidden" data-keep="rows" value="${rows}">
      <input type="hidden" name="baseVersion" value="v1">
      <input type="password" name="password">
      <input type="file" name="photo">
      <input class="no-name">
      <input name="off" data-keep="off">
      <button name="go" value="1">送る</button>
    </form>
    <input name="outside" form="f">`
  return document.querySelector('form')!
}
const field = <T extends Element = HTMLInputElement>(selector: string) => document.querySelector<T>(selector)!
const isChecked = (name: string, value: string) => field(`[name="${name}"][value="${value}"]`).checked

/** 全部の種類の欄を変える */
function changeAll() {
  field('[name=title]').value = '合宿'
  field<HTMLTextAreaElement>('[name=note]').value = '2行\n書いた'
  field<HTMLSelectElement>('select').value = 'practice'
  field('[name=party][value=yes]').checked = true
  field('[name=people][value=u1]').checked = false
  field('[name=people][value=u2]').checked = true
  field('[data-keep=rows]').value = '[1]'
  field('[name=outside]').value = '外の欄'
}

describe('readChanged', () => {
  it('触っていなければ null。変えた欄だけを、もとの値と一緒に読む', () => {
    const form = buildForm()
    expect(readChanged(form)).toBeNull()
    changeAll()
    expect(readChanged(form)).toEqual({
      title: { was: '練習', now: '合宿' },
      note: { was: 'はじめ', now: '2行\n書いた' },
      kind: { was: 'live', now: 'practice' },
      party: { was: '=', now: '=yes' },
      'people=u1': { was: '=u1', now: '' },
      'people=u2': { was: '', now: '=u2' },
      '#rows': { was: '', now: '[1]' },
      outside: { was: '', now: '外の欄' },
    })
  })

  it('パスワード・ファイル・ふつうの隠し項目・名前の無い欄・印で外した欄は読まない', () => {
    const form = buildForm()
    field('[name=password]').value = 'secret'
    field('[name=baseVersion]').value = 'v2'
    field('.no-name').value = 'a'
    field('[name=off]').value = 'b'
    expect(readChanged(form)).toBeNull()
  })

  it('何も選んでいないラジオと、値が空の選択肢を見分ける', () => {
    const form = buildForm({ party: null })
    field('[name=party][value=""]').checked = true
    expect(readChanged(form)).toEqual({ party: { was: '', now: '=' } })
  })
})

describe('putChanged', () => {
  const keepAll = () => {
    const form = buildForm()
    changeAll()
    return readChanged(form)!
  }

  it('読んだものを、開き直したフォームに全部戻す。閉じた中に入った続きは、開いて見せる', () => {
    const kept = keepAll()
    const form = buildForm()
    putChanged(form, kept, false)
    expect(readChanged(form)).toEqual(kept)
    expect(field('details').hasAttribute('open')).toBe(true)
  })

  it('もとの値が変わった欄には入れない。変わっていない欄には入れる', () => {
    const kept = keepAll()
    putChanged(buildForm({ title: 'ほかの人が直した題名', checked: ['u1', 'u2'] }), kept, false)
    expect(field('[name=title]').value).toBe('ほかの人が直した題名')
    expect(isChecked('people', 'u1')).toBe(false)
    expect(isChecked('people', 'u2')).toBe(true)
    expect(isChecked('party', 'yes')).toBe(true)
  })

  it('版が同じと分かっているときは、もとの値が違っても入れる', () => {
    const kept = keepAll()
    putChanged(buildForm({ title: '別のはじめの値' }), kept, true)
    expect(field('[name=title]').value).toBe('合宿')
  })

  it('開いた直後に変えた欄は、上書きしない', () => {
    const kept = keepAll()
    const form = buildForm()
    field('[name=title]').value = 'いま打った'
    field('[name=party][value=no]').checked = true
    putChanged(form, kept, true)
    expect(field('[name=title]').value).toBe('いま打った')
    expect(isChecked('party', 'no')).toBe(true)
    expect(field<HTMLSelectElement>('select').value).toBe('practice')
  })

  it('無くなった選択肢と欄は飛ばす。閉じた中に続きが無ければ、開かない', () => {
    const form = buildForm()
    putChanged(form, { kind: { was: 'live', now: 'gone' }, party: { was: '=', now: '=gone' }, 'people=gone': { was: '', now: '=gone' }, constructor: { was: '', now: 'x' } }, false)
    expect(readChanged(form)).toBeNull()
    expect(field('details').hasAttribute('open')).toBe(false)
  })
})

describe('もとの値が、ほかの人の操作で変わる欄（data-pinned）', () => {
  const buildDecision = ({ day, songs }: { day: string; songs: string[] }) => {
    document.body.innerHTML = `
      <form>
        <input name="place" value="">
        ${['a', 'b'].map((id) => `<input data-pinned type="radio" name="day" value="${id}"${id === day ? ' checked' : ''}>`).join('')}
        ${['s1', 's2', 's3'].map((id) => `<input data-pinned type="checkbox" name="song" value="${id}"${songs.includes(id) ? ' checked' : ''}>`).join('')}
      </form>`
    return document.querySelector('form')!
  }
  const chosen = () => [...document.querySelectorAll<HTMLInputElement>('input:checked')].map(({ value }) => value)

  it('ほかの欄を変えていれば、触っていなくても残し、もとの値が変わっていても、離れたときの選び方に戻す', () => {
    const form = buildDecision({ day: 'a', songs: ['s1', 's2'] })
    expect(readChanged(form)).toBeNull()
    field('[name=place]').value = 'スタジオ'
    const kept = readChanged(form)!
    for (const sameSource of [true, false]) {
      putChanged(buildDecision({ day: 'b', songs: ['s1', 's3'] }), kept, sameSource)
      expect(chosen()).toEqual(['a', 's1', 's2'])
      expect(field('[name=place]').value).toBe('スタジオ')
    }
  })

  it('離れたあとに増えたものは、選ばない', () => {
    const form = buildDecision({ day: 'a', songs: ['s1'] })
    field('[name=place]').value = 'スタジオ'
    const { 'song=s3': _added, ...kept } = readChanged(form)!
    putChanged(buildDecision({ day: 'a', songs: ['s1', 's3'] }), kept, false)
    expect(chosen()).toEqual(['a', 's1'])
  })

  it('開いた直後に選んだものは、上書きしない', () => {
    const kept = (() => {
      const form = buildDecision({ day: 'a', songs: [] })
      field('[name=place]').value = 'スタジオ'
      return readChanged(form)!
    })()
    const form = buildDecision({ day: 'b', songs: [] })
    field('[name=day][value=a]').checked = true
    putChanged(form, { ...kept, day: { was: '=a', now: '=b' } }, true)
    expect(chosen()).toEqual(['a'])
  })
})

it.each([
  ['date', '2027-02-06'],
  ['time', '17:00'],
  ['datetime-local', '2027-02-06T13:00'],
])('日付・時刻の欄を空に戻すときだけ、種類を一度替えて、中を作り直す（%s）', (type, value) => {
  document.body.innerHTML = `<form><input name="at" type="${type}" value="${value}"></form>`
  const form = document.querySelector('form')!
  const changes = new MutationObserver(() => {})
  changes.observe(form, { subtree: true, attributeFilter: ['type'] })

  putChanged(form, { at: { was: value, now: value.replace('2', '1').replace('17', '18') } }, true)
  expect(changes.takeRecords()).toHaveLength(0)
  document.querySelector<HTMLInputElement>('[name=at]')!.value = value

  putChanged(form, { at: { was: value, now: '' } }, true)
  expect(changes.takeRecords()).toHaveLength(2)
  expect(field('[name=at]')).toMatchObject({ value: '', type, defaultValue: value })
})

it('準備の前に打った文は、変えた欄とみなす（TextArea が、もとの文を data-was に置く）', () => {
  document.body.innerHTML = '<form><textarea name="note" data-was="もとの文">打った文</textarea></form>'
  const form = document.querySelector('form')!
  expect(readChanged(form)).toEqual({ note: { was: 'もとの文', now: '打った文' } })
  putChanged(form, { note: { was: 'もとの文', now: '前の続き' } }, true)
  expect(field<HTMLTextAreaElement>('textarea').value).toBe('打った文')
})
