import Link from 'next/link'

/** 一覧に出す、コメントの数。押すと、そのページのコメントへ移る */
export function CommentCount({ href, count }: { href: string; count: number }) {
  return (
    <Link href={`${href}#comments`} className="comment-count" aria-label={`コメント ${count}件`}>
      💬 {count}
    </Link>
  )
}
