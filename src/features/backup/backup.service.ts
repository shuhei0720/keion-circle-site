// 自動バックアップの手順。定時実行と、サイト管理者の「今すぐ保存」の両方から使う。
import { randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { assertSiteAdmin } from '@/lib/authorize'
import { deleteBackup, isBackupPlace, listBackupObjects, putBackup } from '@/lib/backup-storage'
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import { sendNotice } from '@/lib/notifications'
import { claimedKeys, claimOnce, takeQuota } from '@/lib/rate-limit'
import type { Actor } from '@/lib/session'
import { dayKey, instantToWallClock } from '@/lib/wallclock'
import { listSiteAdminRecipients } from '@/features/members/members.service'
import { autoBackupState, BACKUP_PREFIX, backupKey, buildBackupDocument, expiredBackups, parseBackupKey, sortNewestFirst } from './backup.logic'
import { dumpTables } from './backup.repository'
import type { BackupEntry, BackupKind } from './backup.types'

const compress = promisify(gzip)

/** 失敗が続いたとき、1時間に試す回数の上限。1日で数えると、夜中に使い切られた日の朝に、定時実行が何もできなくなる */
const AUTO_ATTEMPTS_PER_HOUR = 3
const HOUR_MS = 60 * 60 * 1000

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
  return { key, kind, takenAt: now, size: body.length }
}

/**
 * 毎日の定時実行。今日（日本時間）の分がもうあれば、何もしない（null）。失敗したら、サイト管理者にメールで知らせてから、失敗として終える。
 * だれでも呼べる受け口から動くので、何度呼ばれても、保存・試行・メールの回数が増えないように、保存先に触る前にデータベースの印で止める
 */
export async function runScheduledBackup(now: Date): Promise<BackupEntry | null> {
  if (!isBackupPlace()) return null
  const clock = instantToWallClock(now)
  const today = dayKey(clock)
  const done = `backup-done:${today}`
  try {
    if ((await claimedKeys([done])).has(done)) return null
    if (await takeQuota([{ key: `backup-auto:${clock.toISOString().slice(0, 13)}`, limit: AUTO_ATTEMPTS_PER_HOUR }], HOUR_MS, now)) {
      const entry = await takeBackup('auto', now)
      await claimOnce(done, now)
      await removeExpired(now)
      return entry
    }
  } catch (err) {
    log.error('backup.scheduled', err)
    await notifyFailure(today, now)
    throw err
  }
  // 上限を超えた回は、メールを出さない（失敗した回が自分で知らせている）。「保存済み」と取り違えないように、失敗として終える
  throw new ValidationError('自動バックアップの回数の上限に達しました。時間をおいてやり直します')
}

/** 失敗をサイト管理者に知らせる（1日1通まで）。知らせられなくても（データベースごと止まっているなど）、元の失敗を隠さない */
async function notifyFailure(today: string, now: Date): Promise<void> {
  try {
    if (!(await claimOnce(`backup-notice:${today}`, now))) return
    await sendNotice(await listSiteAdminRecipients(), {
      subject: '【BOLD 軽音】自動バックアップに失敗しました',
      lines: ['今日の自動バックアップに失敗しました。サイトは使えます。', 'バックアップの画面の「今すぐ保存」でやり直せます。失敗した場合は画面に理由が出ます。'],
      linkLabel: 'バックアップの画面を開く',
      path: '/backup',
    })
  } catch (err) {
    log.error('backup.notifyFailure', err)
  }
}

/**
 * サイト管理者の「今すぐ保存」。
 * @param cleanUp 期限の切れた控えも片付けるか。AI から頼まれたときは、消す操作をさせないために片付けない（次の自動保存が片付ける）
 */
export async function takeBackupNow(actor: Actor, now: Date, { cleanUp = true }: { cleanUp?: boolean } = {}): Promise<BackupEntry> {
  assertSiteAdmin(actor)
  const entry = await takeBackup('manual', now, actor.id)
  if (cleanUp) await removeExpired(now)
  return entry
}

export async function getBackupOverview(actor: Actor, now: Date): Promise<{ entries: BackupEntry[]; auto: ReturnType<typeof autoBackupState> }> {
  assertSiteAdmin(actor)
  const entries = await listEntries()
  return { entries, auto: autoBackupState(entries, now) }
}
