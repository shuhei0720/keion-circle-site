/** @jest-environment jsdom */
import { emptyPicker, isPicker } from '../empty-picker'

const input = (type: string, value = '') => {
  document.body.innerHTML = `<input type="${type}" value="${value}">`
  return document.querySelector('input')!
}

describe('isPicker', () => {
  it.each(['date', 'time', 'datetime-local'])('%s は、選ぶ画面で入れる欄', (type) => {
    expect(isPicker(input(type))).toBe(true)
  })

  it.each(['text', 'number', 'month', 'hidden'])('%s は、ちがう', (type) => {
    expect(isPicker(input(type))).toBe(false)
  })

  it('入力欄でないものは、ちがう', () => {
    document.body.innerHTML = '<textarea></textarea><select></select>'
    expect(isPicker(document.querySelector('textarea')!)).toBe(false)
    expect(isPicker(document.querySelector('select')!)).toBe(false)
  })
})

describe('emptyPicker', () => {
  it.each([
    ['date', '2027-02-01'],
    ['time', '17:00'],
  ])('%s の欄を空にする。種類を一度替えて戻し、もとの値は変えない', (type, value) => {
    const field = input(type, value)
    const changes = new MutationObserver(() => {})
    changes.observe(field, { attributeFilter: ['type'] })
    emptyPicker(field)
    expect(changes.takeRecords()).toHaveLength(2)
    expect(field).toMatchObject({ value: '', type, defaultValue: value })
  })

  it('空の欄は、空のまま', () => {
    const field = input('time')
    emptyPicker(field)
    expect(field).toMatchObject({ value: '', type: 'time' })
  })
})
