import { ValidationError } from '@/lib/errors'
import { asksBooking, parseBooking } from '../booking.logic'

const practice = { kind: 'activity' as const, location: 'スタジオ梅田', isPast: false }

it.each([
  ['場所のある練習', practice, true],
  ['過ぎた日の練習', { ...practice, isPast: true }, false],
  ['場所が空の練習', { ...practice, location: null }, false],
  ['場所が空白だけの練習', { ...practice, location: ' 　' }, false],
  ['ライブ', { ...practice, kind: 'event' as const }, false],
])('スタジオの予約のことを聞くか: %s', (_name, input, expected) => expect(asksBooking(input)).toBe(expected))

it('「これから」と「済み」だけを受け付ける', () => {
  expect(['todo', 'done'].map(parseBooking)).toEqual(['todo', 'done'])
  for (const raw of [undefined, null, '', 'これから', ['todo']]) expect(() => parseBooking(raw)).toThrow(new ValidationError('スタジオの予約が「これから」か「済み」かを選んでください'))
})
