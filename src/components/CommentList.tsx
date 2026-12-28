import Link from 'next/link'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { formatInstant } from '@/lib/wallclock'
import { displayName, type PersonRef } from '@/features/members/members.types'
import { ActionForm } from './ActionForm'
import { Avatar } from './Avatar'
import { RichText } from './RichText'
import { SubmitButton } from './SubmitButton'

type Comment = { id: string; content: string; createdAt: Date; user: PersonRef }

type Props = {
  comments: Comment[]
  viewer: Actor | null
  /** コメントを削除する Server Action。本人と管理者にだけ削除の操作を出す */
  deleteAction: (commentId: string) => Promise<void>
}

/** コメントの一覧（活動報告・予定で共通） */
export function CommentList({ comments, viewer, deleteAction }: Props) {
  if (comments.length === 0) return <p className="meta">コメントはありません。</p>
  return (
    <ul className="line-list">
      {comments.map((comment) => (
        <li key={comment.id}>
          <div className="meta">
            <Avatar url={comment.user.avatarUrl} name={comment.user.name} size={22} />{' '}
            {viewer ? <Link href={`/users/${comment.user.id}`}>{displayName(comment.user)}</Link> : displayName(comment.user)}
            <span className="sep">|</span>
            {formatInstant(comment.createdAt, 'short')}
            {viewer && (viewer.id === comment.user.id || isAdminRole(viewer.role)) && (
              <ActionForm action={deleteAction.bind(null, comment.id)} style={{ display: 'inline' }}>
                <span className="sep">|</span>
                <SubmitButton className="linklike danger" confirm={{ text: 'このコメントを削除しますか？', yes: '削除する' }} ariaLabel={`${displayName(comment.user)}のコメントを削除`}>
                  削除
                </SubmitButton>
              </ActionForm>
            )}
          </div>
          <RichText text={comment.content} />
        </li>
      ))}
    </ul>
  )
}
