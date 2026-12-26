// 自動バックアップの手順。定時実行と、サイト管理者の「いますぐ保存」の両方から使う。
import { randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { assertSiteAdmin } from '@/lib/authorize'
import { deleteBackup, listBackupObjects, putBackup } from '@/lib/backup-storage'
import { log } from '@/lib/logging/logger'
import { sendNotice } from '@/lib/notifications'
import type { Actor } from '@/lib/session'
import { listSiteAdminRecipients } from '@/features/members/members.service'
import { autoBackupState, BACKUP_PREFIX, backupKey, buildBackupDocument, expiredBackups, parseBackupKey, sortNewestFirst } from './backup.logic'
import { dumpTables } from './backup.repository'
import type { BackupEntry, BackupKind } from './backup.types'

const compress = promisify(gzip)

/** 保存済みの一覧（新しい順）。このサイトが付けた名前のものだけを数える */
async function listEntries(): Promise<BackupEntry[]> {
  const objects = await listBackupObjects(BACKUP_PREFIX)
  return sortNewestFirst(
    objects.flatMap(({ key, size }) => {
      const parsed = parseBackupKey(key)
      return parsed ? [{ key, size, ...parsed }] : []
    })
  )
}

/** 古い分を消す。消せなくても、保存そのものは成功しているので失敗にしない（次の回でまた試す） */
async function removeExpired(now: Date): Promise<void> {
  try {
    for (const entry of expiredBackups(await listEntries(), now)) await deleteBackup(entry.key)
  } catch (err) {
    log.error('backup.removeExpired', err)
  }
}

async function takeBackup(kind: BackupKind, now: Date, userId?: string): Promise<BackupEntry> {
  const startedAt = Date.now()
  const tables = await dumpTables()
  const body = await compress(buildBackupDocument(tables, now))
  const key = backupKey(now, kind, randomBytes(8).toString('hex'))
  await putBackup(key, body)
  log.info('backup.take', { kind, userId, tables: tables.length, rows: tables.reduce((sum, table) => sum + table.count, 0), bytes: body.length, ms: Date.now() - startedAt })
  await removeExpired(now)
  return { key, kind, takenAt: now, size: body.length }
}

/** 毎日の定時実行。失敗したら、サイト管理者にメールで知らせてから、失敗として終える */
export async function runScheduledBackup(now: Date): Promise<BackupEntry> {
  try {
    return await takeBackup('auto', now)
  } catch (err) {
    log.error('backup.scheduled', err)
    await notifyFailure()
    throw err
  }
}

/** 失敗をサイト管理者に知らせる。知らせられなくても（データベースごと止まっているなど）、元の失敗を隠さない */
async function notifyFailure(): Promise<void> {
  try {
    await sendNotice(await listSiteAdminRecipients(), {
      subject: '【BOLD 軽音】自動バックアップに失敗しました',
      lines: ['今日の自動バックアップを保存できませんでした。サイトはそのまま使えます。', 'バックアップの画面で「いますぐ保存」を押すと、もう一度試せます。うまくいかないときは、画面に理由が出ます。'],
      linkLabel: 'バックアップの画面を開く',
      path: '/backup',
    })
  } catch (err) {
    log.error('backup.notifyFailure', err)
  }
}

/** サイト管理者の「いますぐ保存」 */
export async function takeBackupNow(actor: Actor, now: Date): Promise<BackupEntry> {
  assertSiteAdmin(actor)
  return takeBackup('manual', now, actor.id)
}

export async function getBackupOverview(actor: Actor, now: Date): Promise<{ entries: BackupEntry[]; auto: ReturnType<typeof autoBackupState> }> {
  assertSiteAdmin(actor)
  const entries = await listEntries()
  return { entries, auto: autoBackupState(entries, now) }
}
