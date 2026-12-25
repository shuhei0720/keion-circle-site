import type { PendingConfirm } from '../assistant.client'

type Props = { confirm: PendingConfirm; busy: boolean; onDecide: (approved: boolean) => void }

/** 実行する前の確認の枠。内容は、AI の文章ではなくサーバーが実際の操作から作ったもの */
export function ConfirmBox({ confirm, busy, onDecide }: Props) {
  return (
    <section className="note confirm-box" aria-label="実行する前の確認">
      <p>
        <strong>{confirm.changed ? '内容が変わったので、もう一度確かめてください。' : 'この内容で実行します。よろしいですか？'}</strong>
      </p>
      {confirm.items.map((item, index) => (
        <div key={index} className="confirm-item">
          <h3>{item.title}</h3>
          <dl>
            {item.rows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          {item.warnings.map((warning) => (
            <p key={warning} className="confirm-warning">
              ※ {warning}
            </p>
          ))}
        </div>
      ))}
      {confirm.also.length > 0 && (
        <div className="confirm-item">
          <h3>あわせて行うこと</h3>
          <ul className="dot-list">
            {confirm.also.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="button-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onDecide(true)}>
          実行する
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => onDecide(false)}>
          やめる
        </button>
      </div>
    </section>
  )
}
