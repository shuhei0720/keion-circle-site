import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole } from '@/lib/roles'
import { getCurrentUser } from '@/lib/session'
import { exampleRequests } from '@/features/assistant/assistant.logic'
import { AskBox } from '@/features/assistant/components/AskBox'
import { buildHomeView, todoCount } from '@/features/home/home.logic'
import { listPolls } from '@/features/polls/polls.service'
import { PostEntry } from '@/features/posts/components/PostEntry'
import { listPostEntries } from '@/features/posts/posts.service'
import { ScheduleRow } from '@/features/schedule/components/ScheduleRow'
import { listSchedules } from '@/features/schedule/schedule.service'

const HOME_POSTS = 3

export default async function HomePage() {
  const user = await getCurrentUser()
  const posts = (await listPostEntries({ perPage: HOME_POSTS })).items

  const recentPosts = (
    <>
      <h2 className="section-title">新しい活動報告</h2>
      {posts.length === 0 ? <p>活動報告はまだありません。</p> : posts.map((post, index) => <PostEntry key={post.id} post={post} eager={!user && index === 0} />)}
      <p style={{ textAlign: 'right' }}>
        <Link href="/posts">活動報告をもっと見る »</Link>
      </p>
    </>
  )

  if (!user) {
    return (
      <>
        <h1 className="page-title">ようこそ</h1>
        <p>BOLD 大阪軽音部のメンバーサイトです。練習やライブの活動報告を載せています。</p>
        <p className="note-plain" style={{ marginTop: 12 }}>
          メンバーの方は、ログインすると予定の確認・出欠の回答・日程調整ができます。
          <br />
          <Link href="/auth/signin">ログイン</Link>
          <span className="sep">|</span>
          <Link href="/auth/signup">新規登録</Link>
        </p>
        {recentPosts}
      </>
    )
  }

  const [schedules, polls] = await Promise.all([listSchedules(user), listPolls(user)])
  const admin = isAdminRole(user.role)
  const now = new Date()
  const { todo, next } = buildHomeView(schedules, polls, { id: user.id, isAdmin: admin }, now)

  return (
    <>
      <h1 className="page-title">ホーム</h1>
      {isAiConfigured() && <AskBox userId={user.id} example={exampleRequests(admin)[1]} />}

      <h2 className="section-title">やること{todoCount(todo) > 0 && `（${todoCount(todo)}件）`}</h2>
      {todoCount(todo) === 0 && <p>いま、やることはありません。</p>}

      {todo.schedulesToAnswer.length > 0 && (
        <>
          <p className="note">
            <strong>出欠を答えてください。</strong>ボタンを押すと、すぐに回答できます。
          </p>
          <ul className="line-list">
            {todo.schedulesToAnswer.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable />
            ))}
          </ul>
        </>
      )}

      {todo.pollsToAnswer.length > 0 && (
        <>
          <p className="note">
            <strong>日程調整に答えてください。</strong>
          </p>
          <ul className="line-list">
            {todo.pollsToAnswer.map((poll) => (
              <li key={poll.id}>
                <Link href={`/polls/${poll.id}`}>{poll.title}</Link>
                <span className="meta">
                  　候補 {poll.optionCount}件・回答 {poll.responseCount}名
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {todo.pollsToDecide.length > 0 && (
        <>
          <p className="note">
            <strong>日程を決めてください。</strong>回答の締切を過ぎた日程調整があります。
          </p>
          <ul className="line-list">
            {todo.pollsToDecide.map((poll) => (
              <li key={poll.id}>
                <Link href={`/polls/${poll.id}/decide`}>{poll.title}</Link>
                <span className="meta">　回答 {poll.responseCount}名</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {todo.reportsToWrite.length > 0 && (
        <>
          <p className="note">
            <strong>活動報告を書いてください。</strong>下書きは用意してあります。写真を足して公開するだけです。
          </p>
          <ul className="line-list">
            {todo.reportsToWrite.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable={false} showReportLink />
            ))}
          </ul>
        </>
      )}

      {next.length > 0 && (
        <>
          <h2 className="section-title">次の予定</h2>
          <ul className="line-list">
            {next.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable />
            ))}
          </ul>
          <p style={{ textAlign: 'right' }}>
            <Link href="/schedule">予定の一覧 »</Link>
          </p>
        </>
      )}

      {recentPosts}
    </>
  )
}
