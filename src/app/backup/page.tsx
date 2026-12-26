import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { isBackupConfigured } from '@/lib/backup-storage'
import { AppError } from '@/lib/errors'
import { isSiteAdminRole } from '@/lib/roles'
import { requireUser } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { formatSize } from '@/features/backup/backup.logic'
import { getBackupOverview } from '@/features/backup/backup.service'
import { BackupNowButton } from '@/features/backup/components/BackupNowButton'
import { BackupSetup } from '@/features/backup/components/BackupSetup'

export const metadata: Metadata = { title: 'バックアップ' }

const SHOWN = 10

export default async function BackupPage() {
  const user = await requireUser('/backup')
  // サイト管理者以外には、ページがあること自体を見せない
  if (!isSiteAdminRole(user.role)) notFound()
  if (!isBackupConfigured()) {
    return (
      <>
        <h1 className="page-title">バックアップ</h1>
        <BackupSetup />
      </>
    )
  }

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
        <p className="note">まだ1つも保存していません。「いますぐ保存」を押して、保存できるか確かめてください。</p>
      ) : auto === 'stopped' ? (
        <p className="note-error">
          自動バックアップが止まっています。{latestAuto ? `最後に自動で保存したのは ${formatInstant(latestAuto.takenAt)} です。` : 'まだ1回も自動で保存できていません。'}
          「いますぐ保存」を押すと、理由が分かることがあります。保存できるのに自動だけが動かないときは、Vercel の環境変数 CRON_SECRET を確かめてください。
        </p>
      ) : (
        <p>
          最後に保存したのは <strong>{formatInstant(entries[0].takenAt)}</strong> です。
          {auto === 'waiting' && '自動の保存は、次の朝4時台から始まります。'}
        </p>
      )}
      <p className="meta" style={{ margin: '8px 0 16px' }}>
        毎日 朝4時台に、メンバー・予定・出欠・日程調整・活動報告の文章などを、外から見えない場所へ保存します。30日分と、それより前は月ごとに1つを12か月残します。
        写真と動画のファイルは入りません。
      </p>
      <BackupNowButton />

      {entries.length > 0 && (
        <>
          <h2 className="section-title">保存した分（{entries.length}件）</h2>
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
          {entries.length > SHOWN && <p className="meta">新しいものから {SHOWN}件を出しています。</p>}
        </>
      )}
      <p className="meta" style={{ marginTop: 12 }}>
        中身にはメールアドレスなどが入るため、この画面からは取り出せません。消えたデータを戻したいときの手順は、リポジトリの docs/dbrestore にあります。
      </p>
    </>
  )
}
