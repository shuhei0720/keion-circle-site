'use client'

import { EMPTY_FORM_STATE } from '@/lib/form-state'
import { FormError } from '@/components/FormError'
import { SubmitButton } from '@/components/SubmitButton'
import { useFormAction } from '@/components/useFormAction'
import { saveProfileAction } from '../members.actions'
import { BIO_MAX, NAME_MAX } from '../members.logic'
import { INSTRUMENT_CHOICES } from '../members.types'

type Props = {
  profile: { name: string | null; bio: string | null; instruments: string[]; emailNotifications: boolean; email: string | null }
}

/** 自分のプロフィールを編集するフォーム */
export function ProfileForm({ profile }: Props) {
  const [state, form] = useFormAction(saveProfileAction, EMPTY_FORM_STATE)
  return (
    <form {...form}>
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
              <label htmlFor="profile-name">
                名前 <span className="required">必須</span>
              </label>
            </th>
            <td>
              <input id="profile-name" name="name" type="text" required maxLength={NAME_MAX} defaultValue={profile.name ?? ''} autoComplete="name" />
            </td>
          </tr>
          <tr>
            <th scope="row">演奏できる楽器</th>
            <td>
              <div role="group" aria-label="演奏できる楽器" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '4px 12px' }}>
                {INSTRUMENT_CHOICES.map((instrument) => (
                  <label key={instrument} style={{ display: 'block', padding: '3px 0' }}>
                    <input type="checkbox" name="instruments" value={instrument} defaultChecked={profile.instruments.includes(instrument)} /> {instrument}
                  </label>
                ))}
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row">
              <label htmlFor="profile-bio">自己紹介</label>
            </th>
            <td>
              <textarea id="profile-bio" name="bio" rows={5} maxLength={BIO_MAX} defaultValue={profile.bio ?? ''} />
              <span className="hint">好きなバンド、やってみたい曲など。{BIO_MAX}文字まで。</span>
            </td>
          </tr>
          <tr>
            <th scope="row">お知らせメール</th>
            <td>
              <label style={{ display: 'block', padding: '3px 0' }}>
                <input type="checkbox" name="emailNotifications" defaultChecked={profile.emailNotifications} /> 新しい予定・日程調整・活動報告をメールで受け取る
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
