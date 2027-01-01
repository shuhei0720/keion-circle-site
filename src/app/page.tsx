import Link from 'next/link'
import { isAiConfigured } from '@/lib/ai'
import { isAdminRole } from '@/lib/roles'
import { getCurrentUser } from '@/lib/session'
import { KeepInput } from '@/components/KeepInput'
import { AskBox } from '@/features/assistant/components/AskBox'
import { AskButton } from '@/features/assistant/components/AskButton'
import { FeeLinks } from '@/features/fees/components/FeeLinks'
import { feeTotals, formatYen, ownUnsettled } from '@/features/fees/fees.logic'
import { listFeeSheets } from '@/features/fees/fees.service'
import { Features } from '@/features/home/components/Features'
import { TodoNote } from '@/features/home/components/TodoNote'
import { buildHomeView, todoCount, type HomeTodo } from '@/features/home/home.logic'
import { HOME_REQUESTS } from '@/features/home/home.requests'
import { SetupNote } from '@/features/members/components/SetupNote'
import { getPushSettings } from '@/features/members/push.service'
import { isSetupLeft } from '@/features/members/setup-later'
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
        <Features />
        {recentPosts}
      </>
    )

  const [schedules, polls, songPolls, fees, openTasks, push] = await Promise.all([
    listSchedules(user),
    listPolls(user),
    listSongPolls(user),
    listFeeSheets(user),
    listOpenTasks(user),
    getPushSettings(user),
  ])
  const setupLeft = await isSetupLeft(push)
  const admin = isAdminRole(user.role)
  const now = new Date()
  const { todo, next } = buildHomeView(schedules, polls, { id: user.id, isAdmin: admin }, now, songPolls, fees, openTasks)
  const ask = (kind: keyof HomeTodo) => (isAiConfigured() ? <AskButton userId={user.id} request={HOME_REQUESTS[kind]} /> : null)

  return (
    <>
      <div className="title-row">
        <h1 className="page-title">ホーム</h1>
        <span className="title-links">
          {admin && (
            <a href="#admin-menu" className="to-admin">
              管理 »
            </a>
          )}
          <Link href="/guide">使い方 »</Link>
        </span>
      </div>
      {setupLeft && <SetupNote {...push} />}
      <h2 className="section-title">やること{todoCount(todo) > 0 && `（${todoCount(todo)}件）`}</h2>
      {todoCount(todo) === 0 && <p>特になし</p>}

      {todo.pollsToAnswer.length > 0 && (
        <section className="todo-box">
          <TodoNote title="日程調整に回答してください" ask={ask('pollsToAnswer')} />
          <ul className="line-list">
            {todo.pollsToAnswer.map((poll) => (
              <li key={poll.id}>
                <Link href={`/polls/${poll.id}`} className="row-link">
                  {poll.title}
                </Link>
                <span className="meta">
                  　候補 {poll.optionCount}件・回答 {poll.responseCount}名
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {todo.schedulesToAnswer.length > 0 && (
        <section className="todo-box">
          <TodoNote title="出欠を回答してください" ask={ask('schedulesToAnswer')} />
          <ul className="line-list">
            {todo.schedulesToAnswer.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable />
            ))}
          </ul>
        </section>
      )}

      {todo.songPollsToVote.length > 0 && (
        <section className="todo-box">
          <TodoNote title="曲の投票をしてください" ask={ask('songPollsToVote')} />
          <ul className="line-list">
            {todo.songPollsToVote.map((poll) => (
              <li key={poll.id}>
                <Link href={`/songs/${poll.id}`} className="row-link">
                  {poll.title}
                </Link>
                <span className="meta">
                  　候補 {poll.candidateCount}曲・投票 {poll.voterCount}名
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {todo.tasksToDo.length > 0 && (
        <section className="todo-box">
          <TodoNote title="担当の準備が残っています" ask={ask('tasksToDo')} />
          <TaskLinks items={todo.tasksToDo.map(({ id, title, schedule }) => ({ key: id, schedule, label: title, detail: schedule.title }))} />
        </section>
      )}

      {todo.feesToPay.length > 0 && (
        <section className="todo-box">
          <TodoNote title="支払いが残っています" ask={ask('feesToPay')} />
          <FeeLinks sheets={todo.feesToPay} detail={(sheet) => formatYen(ownUnsettled(sheet, user.id)!.amount)} />
        </section>
      )}

      {todo.feesToReceive.length > 0 && (
        <section className="todo-box">
          <TodoNote title="受け取っていないお金があります" ask={ask('feesToReceive')} />
          <FeeLinks sheets={todo.feesToReceive} detail={(sheet) => formatYen(ownUnsettled(sheet, user.id)!.amount)} />
        </section>
      )}

      {todo.pollsToDecide.length > 0 && (
        <section className="todo-box">
          <TodoNote title="日程を決めてください" ask={ask('pollsToDecide')} />
          <ul className="line-list">
            {todo.pollsToDecide.map((poll) => (
              <li key={poll.id}>
                <Link href={`/polls/${poll.id}/decide`} className="row-link">
                  {poll.title}
                </Link>
                <span className="meta">　回答 {poll.responseCount}名</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {todo.songPollsToDecide.length > 0 && (
        <section className="todo-box">
          <TodoNote title="演奏する曲を決めてください" ask={ask('songPollsToDecide')} />
          <ul className="line-list">
            {todo.songPollsToDecide.map((poll) => (
              <li key={poll.id}>
                <Link href={`/songs/${poll.id}/decide`} className="row-link">
                  {poll.title}
                </Link>
                <span className="meta">　投票 {poll.voterCount}名</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {todo.tasksToAssign.length > 0 && (
        <section className="todo-box">
          <TodoNote title="準備の担当を決めてください" ask={ask('tasksToAssign')} />
          <TaskLinks items={todo.tasksToAssign.map(({ schedule, titles }) => ({ key: `${schedule.kind}:${schedule.id}`, schedule, label: schedule.title, detail: titles.join('、') }))} />
        </section>
      )}

      {todo.feesOverdue.length > 0 && (
        <section className="todo-box">
          <TodoNote title="未払いの人がいます" ask={ask('feesOverdue')} />
          <FeeLinks sheets={todo.feesOverdue} detail={(sheet) => `残り ${feeTotals(sheet.entries).restCount}名・${formatYen(feeTotals(sheet.entries).rest)}`} />
        </section>
      )}

      {todo.reportsToWrite.length > 0 && (
        <section className="todo-box">
          <TodoNote title="活動報告を書いてください" ask={ask('reportsToWrite')} />
          <ul className="line-list">
            {todo.reportsToWrite.map((item) => (
              <ScheduleRow key={`${item.kind}:${item.id}`} item={item} now={now} answerable={false} showReportLink />
            ))}
          </ul>
        </section>
      )}

      {isAiConfigured() && (
        <KeepInput name="ask" userId={user.id}>
          <AskBox userId={user.id} />
        </KeepInput>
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
            <Link href="/activity-schedules">練習の一覧 »</Link>　<Link href="/events">ライブの一覧 »</Link>
          </p>
        </>
      )}

      {recentPosts}
    </>
  )
}
