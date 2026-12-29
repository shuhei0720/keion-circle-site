import { afterPartyLabel, afterPartyState, parseAfterParty } from '../after-party.logic'

it.each([
  ['yes', true],
  [true, true],
  ['no', false],
  [false, false],
  ['', null],
  ['undecided', null],
  ['あり', null],
  [null, null],
  [undefined, null],
])('%s を読む', (value, expected) => {
  expect(parseAfterParty(value)).toBe(expected)
})

it('決まっていないときは、画面と案内文には何も書かない。AI には「未定」と伝える', () => {
  expect([true, false, null].map(afterPartyLabel)).toEqual(['あり', 'なし', ''])
  expect([true, false, null].map(afterPartyState)).toEqual(['あり', 'なし', '未定'])
})
