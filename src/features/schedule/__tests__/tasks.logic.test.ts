import { assignedTitles, canAssignTask, canFinishTask, parseTaskTitles, suggestedTasks } from '../tasks.logic'

const member = { id: 'm1', isAdmin: false }
const admin = { id: 'a1', isAdmin: true }
const person = (id: string) => ({ id, name: id, avatarUrl: null })

it.each([
  ['準備が無い', [], ['スタジオの予約', '写真の撮影', '活動報告']],
  ['日程を決めたときに入った分だけ', ['スタジオの予約'], ['写真の撮影', '活動報告']],
  ['自分で足した準備がある', ['スタジオの予約', '写真の撮影'], []],
])('足す欄に入れておく準備: %s', (_name, existing, expected) => expect(suggestedTasks(existing)).toEqual(expected))

describe('足す準備の読み方', () => {
  it('1行に1つで読む。空の行・行頭の「・」・同じ名前・もうある名前は除く', () => {
    expect(parseTaskTitles('・スタジオの予約\n\n　写真の撮影 \n写真の撮影\nアンプを運ぶ', ['アンプを運ぶ'])).toEqual(['スタジオの予約', '写真の撮影'])
  })

  it.each([
    ['空', ' \n・\n', [], '準備を入力してください'],
    ['もうある', 'スタジオの予約', ['スタジオの予約'], '同じ準備がもうあります'],
    ['101文字', 'あ'.repeat(101), [], '準備は1つ100文字以内で入力してください（1行に1つ）'],
    ['合わせて21個', '新しい準備', Array.from({ length: 20 }, (_, i) => `準備${i}`), '準備は1つの予定に20個までです'],
  ])('%s なら断る', (_name, text, existing, message) => {
    expect(() => parseTaskTitles(text, existing)).toThrow(message)
  })

  it('100文字と、合わせて20個までは足せる', () => {
    const existing = Array.from({ length: 19 }, (_, i) => `準備${i}`)
    expect(parseTaskTitles('あ'.repeat(100), existing)).toEqual(['あ'.repeat(100)])
  })
})

it.each([
  ['担当の人', member, person('m1'), true],
  ['ほかの人', member, person('m2'), false],
  ['担当がいないときのメンバー', member, null, false],
  ['管理者', admin, person('m2'), true],
])('済みにできるか: %s', (_name, viewer, assignee, expected) => expect(canFinishTask(viewer, { assignee })).toBe(expected))

it.each([
  ['空いている準備に自分が入る', member, null, 'm1', true],
  ['自分が外れる', member, 'm1', null, true],
  ['空いている準備に、ほかの人を入れる', member, null, 'm2', false],
  ['自分の担当を、ほかの人に渡す', member, 'm1', 'm2', false],
  ['ほかの人の担当に入る', member, 'm2', 'm1', false],
  ['ほかの人を外す', member, 'm2', null, false],
  ['管理者が替える', admin, 'm1', 'm2', true],
])('担当を変えられるか: %s', (_name, viewer, from, to, expected) => expect(canAssignTask(viewer, { from, to })).toBe(expected))

it('担当になった人ごとに、準備の名前を並び順でまとめる。外した分と、変えていない分は入れない', () => {
  const tasks = ['予約', '写真', '報告', '片付け'].map((title) => ({ id: title, title }))
  const changes = [
    { taskId: '写真', from: null, to: 'm1' },
    { taskId: '予約', from: 'm2', to: 'm1' },
    { taskId: '報告', from: 'm1', to: null },
  ]
  expect(assignedTitles(changes, tasks)).toEqual([{ userId: 'm1', titles: ['予約', '写真'] }])
})
