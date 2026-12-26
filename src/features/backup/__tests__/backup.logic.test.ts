import { autoBackupState, backupKey, buildBackupDocument, expiredBackups, formatSize, KEEP_LATEST, parseBackupKey, sortByReference } from '../backup.logic'
import type { BackupEntry } from '../backup.types'

const RANDOM = '0123456789abcdef'
const at = (iso: string, kind: 'auto' | 'manual' = 'auto'): BackupEntry => {
  const takenAt = new Date(iso)
  return { key: backupKey(takenAt, kind, RANDOM), kind, takenAt, size: 1 }
}
const NOW = new Date('2026-12-26T00:00:00Z')
const daysAgo = (days: number, base = NOW) => new Date(base.getTime() - days * 86_400_000).toISOString()
/** 新しい7つの枠を、最近の分で埋める（ほかの決まりだけを確かめるため） */
const RECENT = Array.from({ length: 7 }, (_, i) => at(daysAgo(i)))
const removed = (entries: BackupEntry[], now = NOW) => expiredBackups(entries, now).map((entry) => entry.key)

describe('バックアップの名前', () => {
  it('付けた名前から、同じ日時と種類を読み取れる', () => {
    const takenAt = new Date('2026-12-25T19:03:21Z')
    expect(backupKey(takenAt, 'auto', RANDOM)).toBe(`db/2026-12-25T19-03-21Z-auto-${RANDOM}.json.gz`)
    expect(parseBackupKey(backupKey(takenAt, 'manual', RANDOM))).toEqual({ kind: 'manual', takenAt })
  })

  it.each(['db/memo.txt', 'db/2026-12-25T19-03-21Z-auto.json.gz', `db/2026-12-25T19-03-21Z-other-${RANDOM}.json.gz`, `videos/2026-12-25T19-03-21Z-auto-${RANDOM}.json.gz`, `db/2026-13-45T19-03-21Z-auto-${RANDOM}.json.gz`, ''])(
    'このサイトが付けた名前でなければ、数えない: %s',
    (key) => expect(parseBackupKey(key)).toBeNull()
  )
})

describe('古い分の整理', () => {
  it('30日ちょうどまでは、月に何個あっても残す。1秒でも過ぎたら、月の最初の1つ以外は消す', () => {
    const now = new Date('2026-12-31T19:00:00Z')
    const recent = Array.from({ length: KEEP_LATEST }, (_, i) => at(`2026-12-${31 - i}T19:00:00Z`))
    // どちらも日本では12月2日の朝。12月の最初の1つ（1日の分）が別にあるので、日数だけで決まる
    const first = at('2026-11-30T19:00:00Z')
    const over = at('2026-12-01T18:59:59Z')
    const exact = at('2026-12-01T19:00:00Z')
    expect(expiredBackups([...recent, first, over, exact], now).map((entry) => entry.key)).toEqual([over.key])
  })

  it('30日を過ぎた分は、月の最初の1つだけを残す', () => {
    const first = at('2026-10-01T19:00:00Z')
    const later = [at('2026-10-02T19:00:00Z'), at('2026-10-30T19:00:00Z')]
    expect(removed([...RECENT, first, ...later]).sort()).toEqual(later.map((entry) => entry.key).sort())
  })

  it('月の区切りは日本時刻で決める', () => {
    // UTC では9月30日でも、日本では10月1日の朝
    const october = at('2026-09-30T19:00:00Z')
    const next = at('2026-10-01T19:00:00Z')
    expect(removed([...RECENT, october, next])).toEqual([next.key])
  })

  it('12か月前の月までは残し、13か月前は消す', () => {
    const twelve = at('2025-12-05T19:00:00Z')
    const thirteen = at('2025-11-05T19:00:00Z')
    expect(removed([...RECENT, twelve, thirteen])).toEqual([thirteen.key])
  })

  it('保存が長く止まっていても、新しい7つは消さない', () => {
    const old = Array.from({ length: 9 }, (_, i) => at(daysAgo(800 + i)))
    expect(removed(old)).toEqual([old[7].key, old[8].key])
  })
})

describe('自動の保存が動いているかの判定', () => {
  const hoursAgo = (hours: number, kind: 'auto' | 'manual') => at(daysAgo(hours / 24), kind)
  it.each([
    ['最後の自動が49時間前', [hoursAgo(49, 'auto')], 'running'],
    ['最後の自動が51時間前', [hoursAgo(51, 'auto')], 'stopped'],
    ['手動だけが新しい', [hoursAgo(1, 'manual'), hoursAgo(51, 'auto')], 'stopped'],
    ['設定した直後で、手動しか無い', [hoursAgo(1, 'manual')], 'waiting'],
    ['2日以上たっても、手動しか無い', [hoursAgo(1, 'manual'), hoursAgo(51, 'manual')], 'stopped'],
    ['まだ1つも無い', [], 'waiting'],
  ] as const)('%s', (_, entries, expected) => expect(autoBackupState([...entries], NOW)).toBe(expected))
})

describe('ファイルの中身', () => {
  it('行の JSON を読み直さずに、そのまま入れる', () => {
    const rows = '[{"id": "a", "bytes": 12345678901234567890, "text": "改行\\nと\\"引用符\\""}]'
    const text = buildBackupDocument([{ name: 'Post', columns: ['id', 'bytes', 'text'], count: 1, rows }, { name: 'Like', columns: ['id'], count: 0, rows: '[]' }], NOW)
    expect(text).toContain(rows)
    const parsed = JSON.parse(text)
    expect(parsed).toMatchObject({ format: 'bold-keion-backup/1', takenAt: NOW.toISOString() })
    expect(parsed.tables.map((table: { name: string; count: number }) => [table.name, table.count])).toEqual([['Post', 1], ['Like', 0]])
    expect(parsed.tables[0].rows[0].text).toBe('改行\nと"引用符"')
  })

  it('参照される側のテーブルを先に並べる', () => {
    const order = sortByReference(['Comment', 'Like', 'Post', 'User'], [
      { child: 'Comment', parent: 'Post' },
      { child: 'Comment', parent: 'User' },
      { child: 'Comment', parent: 'Comment' },
      { child: 'Post', parent: 'User' },
      { child: 'Like', parent: 'Post' },
      { child: 'Post', parent: '控えに入れないテーブル' },
    ])
    expect(order).toEqual(['User', 'Post', 'Comment', 'Like'])
  })

  it('互いに参照し合うテーブルがあっても、全部を並べて終わる', () => {
    expect(sortByReference(['A', 'B', 'C'], [{ child: 'A', parent: 'B' }, { child: 'B', parent: 'A' }, { child: 'C', parent: 'A' }]).sort()).toEqual(['A', 'B', 'C'])
  })
})

it.each([
  [0, '1 KB'],
  [131_072, '128 KB'],
  [1_572_864, '1.5 MB'],
])('大きさの表示: %d', (bytes, text) => expect(formatSize(bytes)).toBe(text))
