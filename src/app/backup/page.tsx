import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppError } from '@/lib/errors'
import { isSiteAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { formatSize } from '@/features/backup/backup.logic'
import { getBackupOverview } from '@/features/backup/backup.service'
import { BackupNowButton } from '@/features/backup/components/BackupNowButton'

export const metadata: Metadata = { title: 'バックアップ' }

const SHOWN = 10

export default async function BackupPage() {
  const user = await requireUser('/backup')
  // サイト管理者以外には、ページがあること自体を見せない
  if (!isSiteAdminRole(user.role)) notFound()

  // 保存先の設定が違うときは、エラー画面にせず、直し方をこの画面に出す
  const overview = await getBackupOverview(user, new Date()).catch((err: unknown) => {
    if (err instanceof AppError) return err.message
    throw err
  })
  if (typeof overview === 'string') {
    return (
      <>
        <h1 className="page-title">バックアップ</h1>
        <p className="note-error">
          {overview}
        </p>
      </>
    )
  }

  const { entries, auto } = overview
  const latestAuto = entries.find((entry) => entry.kind === 'auto')
  return (
    <>
      <h1 className="page-title">バックアップ</h1>
      {entries.length === 0 ? (
        <p className="note">バックアップがまだありません。「今すぐ保存」で保存できるか確認してください。</p>
      ) : auto === 'stopped' ? (
        <p className="note-error">
          自動バックアップが止まっています（{latestAuto ? `最後の自動保存: ${formatInstant(latestAuto.takenAt)}` : '自動保存の記録なし'}）。
          「今すぐ保存」でエラーが出る場合は、その内容を直してください。出ない場合は Vercel の Cron Jobs を確認してください。
        </p>
      ) : (
        <p>
          最終保存: <strong>{formatInstant(entries[0].takenAt)}</strong>
          {auto === 'waiting' && '（自動保存は次の朝4時台から）'}
        </p>
      )}
      <p className="meta" style={{ margin: '8px 0 16px' }}>
        毎日 朝4時台に自動で保存します。残るのは直近30日分と、それより前は月に1つ（12か月分）です。
        写真と動画のファイルは含みません。
      </p>
      <BackupNowButton />

      {entries.length > 0 && (
        <>
          <h2 className="section-title">保存したもの（{entries.length}件）</h2>
          <table className="grid-table">
            <thead>
              <tr>
                <th scope="col">日時</th>
                <th scope="col">種類</th>
                <th scope="col">大きさ</th>
              </tr>
            </thead>
            <tbody>
              {entries.slice(0, SHOWN).map((entry) => (
                <tr key={entry.key}>
                  <td>{formatInstant(entry.takenAt)}</td>
                  <td>{entry.kind === 'auto' ? '自動' : '手動'}</td>
                  <td>{formatSize(entry.size)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {entries.length > SHOWN && <p className="meta">新しい順に {SHOWN}件まで表示</p>}
        </>
      )}
      <p className="meta" style={{ marginTop: 12 }}>
        メールアドレスなどを含むため、ここからはダウンロードできません。復元の手順はリポジトリの docs/dbrestore にあります。
      </p>
    </>
  )
}
