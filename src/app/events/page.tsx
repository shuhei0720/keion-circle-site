import { redirect } from 'next/navigation'

// 以前の一覧ページの URL。予定の一覧は /schedule にまとめた
export default function Page() {
  redirect('/schedule')
}
