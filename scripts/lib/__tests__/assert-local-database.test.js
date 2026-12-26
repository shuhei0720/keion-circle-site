import { assertLocalDatabase, databaseHostOf, isLocalDatabaseUrl } from '../assert-local-database.js'

describe('isLocalDatabaseUrl', () => {
  it.each([
    'postgresql://keion:keion@localhost:5432/keion_dev',
    'postgresql://postgres:postgres@127.0.0.1:5432/test',
    'postgresql://user:pw@[::1]:5432/test',
    'postgresql://user:pw@localhost/test?schema=public',
  ])('ローカルの接続先 %s は許可する', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(true)
  })

  it.each([
    'postgresql://postgres.abc:pw@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true',
    'postgresql://user:pw@db.example.com:5432/app',
    // ユーザー名やデータベース名に localhost と書いてあっても、ホストが外なら拒否する
    'postgresql://localhost:pw@db.example.com:5432/localhost',
    'postgresql://user:pw@localhost.example.com:5432/app',
    'postgresql://user:pw@192.168.1.10:5432/app',
    // host= を付けると、Prisma はそちらへつなぐ
    'postgresql://user:pw@localhost:5432/app?host=db.example.com',
  ])('ローカル以外の接続先 %s は拒否する', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false)
  })

  it.each([undefined, '', 'これは接続文字列ではない'])('未設定・不正な値 %p は拒否する', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false)
  })
})

describe('databaseHostOf', () => {
  it.each([
    ['postgresql://user:pw@db.example.com:5432/app', 'db.example.com'],
    // 画面に出す名前と、確かめる名前は、実際につながるほうにする
    ['postgresql://user:pw@localhost:5432/app?host=db.example.com', 'db.example.com'],
    ['postgresql://user:pw@localhost:5432/app?host=localhost&host=db.example.com', 'localhost,db.example.com'],
    ['postgresql://user:pw@localhost:5432/app?host=', ''],
    ['これは接続文字列ではない', ''],
    [undefined, ''],
  ])('%s の接続先は「%s」', (url, host) => {
    expect(databaseHostOf(url)).toBe(host)
  })
})

describe('assertLocalDatabase', () => {
  it('ローカルなら何もしない', () => {
    expect(() => assertLocalDatabase('postgresql://keion:keion@localhost:5432/keion_dev')).not.toThrow()
  })

  it('ローカル以外なら、実行前に例外で止める', () => {
    expect(() => assertLocalDatabase('postgresql://user:pw@db.example.com:5432/app')).toThrow('ローカル')
  })

  it('未設定でも黙って通さない', () => {
    expect(() => assertLocalDatabase(undefined)).toThrow('ローカル')
  })
})
