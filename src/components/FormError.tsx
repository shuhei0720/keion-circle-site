/** フォームのエラー表示。読み上げソフトにも伝わるよう role="alert" を付ける */
export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <p className="note-error" role="alert">
      {message}
    </p>
  )
}
