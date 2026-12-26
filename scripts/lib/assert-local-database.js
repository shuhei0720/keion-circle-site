// 接続先がローカルの PostgreSQL であることを確かめる。
// 開発用スクリプトと E2E テストは固定パスワードのユーザーを作るため、本番 DB に向けて実行してはいけない。

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/**
 * 接続文字列のホストがローカルかどうかを返す。
 * `?host=` を付けると、Prisma はそちらへつなぐ。URL のホストだけでは分からないので、付いていたらローカルと見なさない。
 * @param {string | undefined} databaseUrl
 * @returns {boolean}
 */
export function isLocalDatabaseUrl(databaseUrl) {
  if (!databaseUrl) return false
  let url
  try {
    url = new URL(databaseUrl)
  } catch {
    return false
  }
  return LOCAL_HOSTS.has(url.hostname) && !url.searchParams.has('host')
}

/**
 * ローカル以外に接続しようとしていたら例外で止める。
 * @param {string | undefined} databaseUrl
 */
export function assertLocalDatabase(databaseUrl) {
  if (!isLocalDatabaseUrl(databaseUrl)) {
    throw new Error(
      'DATABASE_URL がローカル（localhost）を指していません。' +
        '開発用スクリプトとテストは本番・共有のデータベースに対して実行できません。'
    )
  }
}
