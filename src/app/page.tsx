import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole } from '@/lib/roles'
import { getCurrentUser } from '@/lib/session'
import { exampleRequests } from '@/features/assistant/assistant.logic'
import { AskBox } from '@/features/assistant/components/AskBox'
import { FeeLinks } from '@/features/fees/components/FeeLinks'
import { feeTotals, formatYen, ownUnsettled } from '@/features/fees/fees.logic'
import { listFeeSheets } from '@/features/fees/fees.service'
import { buildHomeView, todoCount } from '@/features/home/home.logic'
import { listPolls } from '@/features/polls/polls.service'
import { PostEntry } from '@/features/posts/components/PostEntry'
import { listPostEntries } from '@/features/posts/posts.service'
import { ScheduleRow } from '@/features/schedule/components/ScheduleRow'
import { TaskLinks } from '@/features/schedule/components/TaskLinks'
import { listSchedules } from '@/features/schedule/schedule.service'
import { listOpenTasks } from '@/features/schedule/tasks.service'
import { listSongPolls } from '@/features/songs/songs.service'

const HOME_POSTS = 3

export default async function HomePage() {
  const user = await getCurrentUser()
  const posts = (await listPostEntries(user, { perPage: HOME_POSTS })).items

  const recentPosts = (
    <>
      <h2 className="section-title">新しい活動報告</h2>
      {posts.length === 0 ? <p>活動報告はありません。</p> : posts.map((post) => <PostEntry key={post.id} post={post} />)}
      <p style={{ textAlign: 'right' }}>
        <Link href="/posts">活動報告の一覧 »</Link>
      </p>
    </>
  )

  // 題名（h1）とログインの入り口は、帯（TopHeader）にある
  if (!user)
    return (
      <>
        {/* リンクでトップに来たとき、本文ではなく帯の上端まで戻す（Next は本文の上端の位置だけを見て、戻すかどうかを決める） */}
        <span className="page-top" aria-hidden="true" />
        {recentPosts}
      </>
    )

  const [schedules, polls, songPolls, fees, openTasks] = await Promise.all([listSchedules(user), listPolls(user), listSongPolls(user), listFeeSheets(user), listOpenTasks(user)])
  const admin = isAdminRole(user.role)
  const now = new Date()
  const { todo, next } = buildHomeView(schedules, polls, { id: user.id, isAdmin: admin }, now, songPolls, fees, openTasks)

  return (
    <>
      <div className="title-row">
        <h1 className="page-title">ホーム</h1>
        <Link href="/guide">使い方 »</Link>
      </div>
      <h2 className="section-title">やること{todoCount(todo) > 0 && `（${todoCount(todo)}件）`}</h2>
      {todoCount(todo) === 0 && <p>特になし</p>}

      {todo.pollsToAnswer.length > 0 && (
        <>
          <p className="note">
            <strong>日程調整に回答してください</strong>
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

      {todo.schedulesToAnswer.length > 0 && (
        <>
          <p className="note">
            <strong>出欠を回答してください</strong>
          </p>
          <ul className="line-list">
            {todo.schedulesToAnswer.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable />
            ))}
          </ul>
        </>
      )}

      {todo.songPollsToVote.length > 0 && (
        <>
          <p className="note">
            <strong>演奏する曲の候補を出して、投票してください</strong>
          </p>
          <ul className="line-list">
            {todo.songPollsToVote.map((poll) => (
              <li key={poll.id}>
                <Link href={`/songs/${poll.id}`}>{poll.title}</Link>
                <span className="meta">
                  　候補 {poll.candidateCount}曲・投票 {poll.voterCount}名
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {todo.tasksToDo.length > 0 && (
        <>
          <p className="note">
            <strong>担当の準備が残っています</strong>
          </p>
          <TaskLinks items={todo.tasksToDo.map(({ id, title, schedule }) => ({ key: id, schedule, label: title, detail: schedule.title }))} />
        </>
      )}

      {todo.feesToPay.length > 0 && (
        <>
          <p className="note">
            <strong>支払いが残っています</strong>
          </p>
          <FeeLinks sheets={todo.feesToPay} detail={(sheet) => formatYen(ownUnsettled(sheet, user.id)!.amount)} />
        </>
      )}

      {todo.feesToReceive.length > 0 && (
        <>
          <p className="note">
            <strong>受け取っていないお金があります</strong>（受け取ったら、ページで「受け取った」を押してください）
          </p>
          <FeeLinks sheets={todo.feesToReceive} detail={(sheet) => formatYen(ownUnsettled(sheet, user.id)!.amount)} />
        </>
      )}

      {todo.pollsToDecide.length > 0 && (
        <>
          <p className="note">
            <strong>日程を決めてください</strong>（回答の締切を過ぎています）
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

      {todo.songPollsToDecide.length > 0 && (
        <>
          <p className="note">
            <strong>演奏する曲を決めてください</strong>（投票の締切を過ぎています）
          </p>
          <ul className="line-list">
            {todo.songPollsToDecide.map((poll) => (
              <li key={poll.id}>
                <Link href={`/songs/${poll.id}/decide`}>{poll.title}</Link>
                <span className="meta">　投票 {poll.voterCount}名</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {todo.tasksToAssign.length > 0 && (
        <>
          <p className="note">
            <strong>準備の担当を決めてください</strong>
          </p>
          <TaskLinks items={todo.tasksToAssign.map(({ schedule, titles }) => ({ key: `${schedule.kind}:${schedule.id}`, schedule, label: schedule.title, detail: titles.join('、') }))} />
        </>
      )}

      {todo.feesOverdue.length > 0 && (
        <>
          <p className="note">
            <strong>未払いの人がいます</strong>（集金の期限を過ぎています）
          </p>
          <FeeLinks sheets={todo.feesOverdue} detail={(sheet) => `残り ${feeTotals(sheet.entries).restCount}名・${formatYen(feeTotals(sheet.entries).rest)}`} />
        </>
      )}

      {todo.reportsToWrite.length > 0 && (
        <>
          <p className="note">
            <strong>活動報告を書いてください</strong>（日時・場所・参加した人は入力済み）
          </p>
          <ul className="line-list">
            {todo.reportsToWrite.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable={false} showReportLink />
            ))}
          </ul>
        </>
      )}

      {isAiConfigured() && <AskBox userId={user.id} example={exampleRequests(admin)[1]} />}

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
