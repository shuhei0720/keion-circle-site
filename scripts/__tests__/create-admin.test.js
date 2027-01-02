/** @jest-environment node */
import { spawnSync } from 'node:child_process'

// 止まる場合だけを、実際に動かして確かめる（接続先は架空の名前なので、止まらなくても、どこにもつながらない）
it.each([
  ['外の接続先なのに、名前を指定していない', [], '（db.example.com）はローカルではありません'],
  ['指定した名前と違う', ['--confirm-host=other.example.com'], '違います'],
  ['= を付け忘れた', ['--confirm-host', 'db.example.com'], '使い方'],
])('create-admin.js は、%sなら止まる', (_, args, message) => {
  const result = spawnSync(process.execPath, ['scripts/create-admin.js', 'admin@example.com', 'password123', ...args], {
    env: { ...process.env, DATABASE_URL: 'postgresql://user:pw@db.example.com:5432/app' },
    encoding: 'utf8',
  })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain(message)
})
