import type { exampleTopics } from '../assistant.logic'

export type ExampleTopic = ReturnType<typeof exampleTopics>[number]

type Props = { topics: ExampleTopic[]; open: boolean; disabled: boolean; onChoose: (request: string) => void }

/** 頼み方の例。押すと入力欄に入る。会話の途中では畳んでおく（続けて別のことを頼むときに開く） */
export function ExampleList({ topics, open, disabled, onChoose }: Props) {
  return (
    <details className="chat-examples" open={open}>
      <summary>例文</summary>
      {topics.map(({ topic, requests }) => (
        <section key={topic}>
          <h2>{topic}</h2>
          <ul>
            {requests.map((request) => (
              <li key={request}>
                <button type="button" className="linklike" disabled={disabled} onClick={() => onChoose(request)}>
                  {request}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </details>
  )
}
