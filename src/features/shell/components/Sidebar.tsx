import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole, isSiteAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { addDays, dayKey, formatInstant, formatWallClock, instantToWallClock, monthKey, parseWallClock, startOfDay } from '@/lib/wallclock'
import { listPostMonths, listPosts } from '@/features/posts/posts.service'
import { monthLabel } from '@/features/posts/posts.logic'
import { listSchedules } from '@/features/schedule/schedule.service'
import { KIND_LABEL, schedulePath } from '@/features/schedule/schedule.logic'
import { CalendarBox } from './CalendarBox'

/**
 * 右側（スマホでは下）に並ぶ、管理メニュー・カレンダー・これからの予定・最近の報告・月別の一覧。
 * 「これからの予定」と「最近の活動報告」は、メニューからすぐ開けるので、スマホでは出さない（本文の下に長く続くのを防ぐ）
 */
export async function Sidebar({ user }: { user: Actor | null }) {
  const now = new Date()
  const today = startOfDay(instantToWallClock(now))
  const month = monthKey(today)
  const monthStart = parseWallClock(`${month}-01`)!

  const [schedules, recent, months] = await Promise.all([
    // 今月の頭から3か月ぶん（カレンダーと「これからの予定」の両方に使う）
    user ? listSchedules(user, { from: monthStart, before: addDays(monthStart, 93) }) : Promise.resolve([]),
    listPosts({ perPage: 5 }),
    listPostMonths(),
  ])

  const dated = schedules.filter((s) => s.date).sort((a, b) => a.date!.getTime() - b.date!.getTime())
  const calendarLinks = new Map<string, string>()
  for (const s of dated) {
    const key = dayKey(s.date!)
    if (!calendarLinks.has(key)) calendarLinks.set(key, schedulePath(s.kind, s.id))
  }
  const upcoming = dated.filter((s) => s.date!.getTime() >= today.getTime()).slice(0, 4)

  return (
    <>
      {user && isAdminRole(user.role) && (
        <section className="side-box">
          <h2>管理メニュー</h2>
          <ul className="side-links">
            <li>
              <Link href="/posts/new">活動報告を書く</Link>
            </li>
            <li>
              <Link href="/activity-schedules/new">活動の予定を登録する</Link>
            </li>
            <li>
              <Link href="/events/new">イベントを登録する</Link>
            </li>
            <li>
              <Link href="/posts/drafts">下書きの一覧</Link>
            </li>
            <li>
              <Link href="/posts/videos">動画を軽くする</Link>
            </li>
            {isSiteAdminRole(user.role) && (
              <li>
                <Link href="/users/manage">メンバーの管理</Link>
              </li>
            )}
            {isSiteAdminRole(user.role) && (
              <li>
                <Link href="/backup">バックアップ</Link>
              </li>
            )}
            {isSiteAdminRole(user.role) && !isAiConfigured() && (
              <li>
                <Link href="/assistant">AIに頼む機能を使えるようにする</Link>
              </li>
            )}
          </ul>
        </section>
      )}

      {user ? (
        <>
          <section className="side-box">
            <h2>カレンダー</h2>
            <CalendarBox month={month} links={calendarLinks} today={dayKey(today)} />
          </section>

          <section className="side-box pc-only">
            <h2>これからの予定</h2>
            {upcoming.length === 0 ? (
              <p className="small">予定はまだありません。</p>
            ) : (
              <ul>
                {upcoming.map((s) => (
                  <li key={`${s.kind}:${s.id}`}>
                    <span className="small">
                      {formatWallClock(s.date!, 'short')}［{KIND_LABEL[s.kind]}］
                    </span>
                    <br />
                    <Link href={schedulePath(s.kind, s.id)}>{s.title}</Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="small" style={{ textAlign: 'right', marginTop: 4 }}>
              <Link href="/schedule">予定の一覧 »</Link>
            </p>
          </section>
        </>
      ) : (
        <section className="side-box">
          <h2>メンバーの方へ</h2>
          <p className="small" style={{ lineHeight: 1.7 }}>
            予定の確認や出欠の回答は、ログインしてからご利用ください。
          </p>
          <p style={{ marginTop: 6 }}>
            <Link href="/auth/signin">ログイン</Link>
            <span className="sep">|</span>
            <Link href="/auth/signup">新規登録</Link>
          </p>
        </section>
      )}

      <section className="side-box pc-only">
        <h2>最近の活動報告</h2>
        {recent.items.length === 0 ? (
          <p className="small">まだありません。</p>
        ) : (
          <ul>
            {recent.items.map((post) => (
              <li key={post.id}>
                <Link href={`/posts/${post.id}`}>{post.title}</Link> <span className="small nowrap">({formatInstant(post.createdAt, 'shortDate').replace(/\(.\)$/, '')})</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {months.length > 0 && (
        <section className="side-box">
          <h2>月別</h2>
          <ul className="side-links">
            {months.slice(0, 12).map((m) => (
              <li key={m.month}>
                <Link href={`/posts?month=${m.month}`}>{monthLabel(m.month)}</Link> <span className="small">({m.count})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
