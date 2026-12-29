import Link from 'next/link'
import { parseReplyLine } from '../assistant.logic'

/** AI の返事を表示する。HTML としては解釈せず、サイトの中と、スタジオの予約ページへのリンクだけを有効にする */
export function Reply({ text }: { text: string }) {
  return (
    <div className="rich-text">
      {text
        .trim()
        .split('\n')
        .map((line, index) => (
          <div key={index}>
            {parseReplyLine(line).map((segment, i) =>
              segment.type === 'link' ? (
                // 外のページ（スタジオの予約）は別のタブで開く。同じタブで開くと、会話が消える
                <Link key={i} href={segment.href} {...(segment.href.startsWith('/') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
                  {segment.label}
                </Link>
              ) : (
                <span key={i}>{segment.value}</span>
              )
            )}
            {line === '' && <br />}
          </div>
        ))}
    </div>
  )
}
