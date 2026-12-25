import { linkLabel, parseRichText } from '@/lib/rich-text'

/** 利用者が入力した文章を表示する。改行を保ち、URL をリンクにする。HTML としては解釈しない */
export function RichText({ text, className }: { text: string | null | undefined; className?: string }) {
  const lines = parseRichText(text)
  if (lines.length === 0) return null
  return (
    <div className={`rich-text ${className ?? ''}`.trim()}>
      {lines.map((line, index) => (
        <span key={index} className={line.kind === 'heading' ? 'heading' : undefined}>
          {line.segments.map((segment, i) =>
            segment.type === 'link' ? (
              <a key={i} href={segment.href} target="_blank" rel="noopener noreferrer">
                {linkLabel(segment.href)}
              </a>
            ) : (
              segment.value
            )
          )}
          {index < lines.length - 1 ? '\n' : null}
        </span>
      ))}
    </div>
  )
}
