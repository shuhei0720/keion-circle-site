'use client'

import { useState } from 'react'
import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { TextArea } from '@/components/TextArea'
import { useFormAction } from '@/components/useFormAction'
import { saveProfileAction } from '../members.actions'
import { BIO_MAX, NAME_MAX } from '../members.logic'
import { InstrumentChecks } from './InstrumentChecks'

type Props = {
  profile: { name: string | null; bio: string | null; instruments: string[]; emailNotifications: boolean; email: string | null }
}

/** 自分のプロフィールを編集するフォーム */
export function ProfileForm({ profile }: Props) {
  const [state, form] = useFormAction(saveProfileAction, EMPTY_FORM_STATE)
  // 保存できたら、楽器の欄を作り直す（count を変える）。保存した形と、チェック・名前の欄を合わせる
  const [count, setCount] = useState(0)
  return (
    <form {...form} onReset={() => setCount((n) => n + 1)}>
      <FormError message={state.error} />
      {state.saved && (
        <p className="note" role="status">
          保存しました。
        </p>
      )}
      <table className="form-table">
        <tbody>
          <tr>
            <th scope="row">
              <label htmlFor="profile-name">名前</label>
              <span className="required">必須</span>
            </th>
            <td>
              <input id="profile-name" name="name" type="text" required maxLength={NAME_MAX} defaultValue={profile.name ?? ''} autoComplete="name" />
            </td>
          </tr>
          <tr>
            <th scope="row">演奏できる楽器</th>
            <td>
              {/* 書いた名前が一覧の楽器だったときは、チェックのほうへ移す。楽器が変わらなかったときも、外れたチェックと残った欄が食い違わないようにする */}
              <InstrumentChecks key={`${profile.instruments.join('\n')}:${count}`} instruments={profile.instruments} />
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="profile-bio">自己紹介</label>
            </th>
            <td>
              <TextArea id="profile-bio" name="bio" rows={5} maxLength={BIO_MAX} defaultValue={profile.bio ?? ''} />
              <span className="hint">好きなバンド、やりたい曲など（{BIO_MAX}文字まで）</span>
            </td>
          </tr>
          <tr>
            <th scope="row">お知らせメール</th>
            <td>
              <label className="check">
                <input type="checkbox" name="emailNotifications" defaultChecked={profile.emailNotifications} />
                <span>新しい予定・日程調整・活動報告をメールで受け取る</span>
              </label>
              <span className="hint" style={{ wordBreak: 'break-all' }}>送り先: {profile.email ?? '（メールアドレス未登録）'}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <div className="button-row">
        <SubmitButton className="btn btn-primary" pendingLabel="保存中…">
          保存する
        </SubmitButton>
      </div>
    </form>
  )
}
