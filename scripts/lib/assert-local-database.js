// 接続先がローカルの PostgreSQL であることを確かめる。
// 開発用スクリプトと E2E テストは固定パスワードのユーザーを作るため、本番 DB に向けて実行してはいけない。

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

const parseUrl = (databaseUrl) => (databaseUrl && URL.canParse(databaseUrl) ? new URL(databaseUrl) : null)

/**
 * 実際につながるホスト名を返す。読み取れなければ空。
 * `?host=` を付けると、Prisma は URL のホストではなく、そちらへつなぐ。
 * @param {string | undefined} databaseUrl
 * @returns {string}
 */
export function databaseHostOf(databaseUrl) {
  const url = parseUrl(databaseUrl)
  if (!url) return ''
  return url.searchParams.has('host') ? url.searchParams.getAll('host').join(',') : url.hostname
}

/**
 * 接続先がローカルかどうかを返す。`?host=` が付いていたら、行き先に関わらずローカルと見なさない。
 * @param {string | undefined} databaseUrl
 * @returns {boolean}
 */
export function isLocalDatabaseUrl(databaseUrl) {
  const url = parseUrl(databaseUrl)
  return url !== null && LOCAL_HOSTS.has(url.hostname) && !url.searchParams.has('host')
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
