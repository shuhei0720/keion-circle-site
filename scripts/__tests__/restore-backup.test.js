/** @jest-environment node */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const SCRIPT = path.resolve('scripts/restore-backup.js')
const REMOTE = "DATABASE_URL='postgresql://user:pw@db.example.com:5432/app'\n"

// 接続先の選び方だけを、実際に動かして確かめる。控えのファイルは渡さないので、データベースにつながる前に必ず止まる
describe('restore-backup.js の接続先', () => {
  let folder
  beforeAll(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-'))
    fs.writeFileSync(path.join(folder, '.env.restore'), REMOTE)
    fs.writeFileSync(path.join(folder, '.env.local'), REMOTE)
    fs.writeFileSync(path.join(folder, '.env.empty'), 'OTHER=1\n')
  })
  afterAll(() => fs.rmSync(folder, { recursive: true }))

  /** 手元の .env が先に読まれて、手元の接続先が入っている状態で動かす */
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, 'none.json', ...args], {
      cwd: folder,
      env: { ...process.env, DATABASE_URL: 'postgresql://user:pw@localhost:5432/app' },
      encoding: 'utf8',
    }).stderr

  it('--env で渡したファイルの接続先を使う', () => {
    expect(run('--env', '.env.restore')).toContain('（db.example.com）はローカルではありません')
    // 名前が合えば先へ進み、控えのファイルが無いので止まる
    expect(run('--env', '.env.restore', '--confirm-host=db.example.com')).toContain('ENOENT')
  })

  it('--env を付けなければ、先に入っている接続先を .env.local で上書きしない', () => {
    expect(run('--confirm-host=localhost')).toContain('ENOENT')
  })

  it.each([
    ['ファイルが無い', ['--env', '.env.none'], '.env.none に DATABASE_URL が必要です'],
    ['ファイルに接続先が無い', ['--env', '.env.empty'], '.env.empty に DATABASE_URL が必要です'],
    ['ファイルの名前が無い', ['--env'], '知らない引数です: --env'],
    ['手元につながっているのに、外の名前を指定した', ['--confirm-host=db.example.com'], '違います'],
  ])('%s なら止める', (_, args, message) => {
    expect(run(...args)).toContain(message)
  })
})
