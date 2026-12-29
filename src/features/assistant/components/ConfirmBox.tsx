import type { ReactNode, Ref } from 'react'
import { Photo } from '@/features/media/components/Photo'
import type { PendingConfirm } from '../assistant.client'
import { LateButton } from './LateButton'

type Props = {
  ref: Ref<HTMLElement>
  confirm: PendingConfirm
  busy: boolean
  /** 枠の先頭に出す知らせ */
  notice: ReactNode
  onDecide: (approved: boolean) => void
}

/** 実行する前の確認の枠。内容は、AI の文章ではなくサーバーが実際の操作から作ったもの */
export function ConfirmBox({ ref, confirm, busy, notice, onDecide }: Props) {
  return (
    <section ref={ref} className="note confirm-box" aria-label="実行する前の確認">
      {notice}
      <p>
        <strong>{confirm.changed ? '内容が変わりました。もう一度確認してください。' : 'この内容で実行しますか？'}</strong>
      </p>
      {confirm.items.map((item, index) => (
        <div key={index} className="confirm-item">
          <h3>{item.title}</h3>
          <dl>
            {item.rows.map((row, i) => (
              <div key={i}>
                <dt>{row.label}</dt>
                <dd className={row.names && 'names'}>{row.value}</dd>
              </div>
            ))}
          </dl>
          {item.photos && item.photos.length > 0 && (
            <div className="photo-grid confirm-photos">
              {item.photos.map((url, i) => (
                <div key={url} className="photo">
                  <Photo url={url} alt={`写真 ${i + 1}`} sizes="112px" />
                </div>
              ))}
            </div>
          )}
          {item.warnings.map((warning) => (
            <p key={warning} className="confirm-warning">
              ※ {warning}
            </p>
          ))}
        </div>
      ))}
      {confirm.also.length > 0 && (
        <div className="confirm-item">
          <h3>一緒に実行する操作</h3>
          <ul className="dot-list">
            {confirm.also.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="button-row">
        <LateButton type="button" className="btn btn-primary" disabled={busy} onClick={() => onDecide(true)}>
          実行する
        </LateButton>
        <button type="button" className="btn" disabled={busy} onClick={() => onDecide(false)}>
          キャンセル
        </button>
      </div>
    </section>
  )
}
