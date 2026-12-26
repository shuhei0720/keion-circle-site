import type { GuideTopic } from '../guide.content'
import { GuideClip } from './GuideClip'

/** 使い方の1項目。手順と、あれば操作の動画 */
export function GuideSection({ topic }: { topic: GuideTopic }) {
  return (
    <section id={topic.id} className="entry guide-topic">
      <div>
        <h3 className="entry-title">{topic.title}</h3>
        <ol className="guide-steps">
          {topic.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      {topic.clip && <GuideClip clip={topic.clip} title={topic.title} />}
    </section>
  )
}
