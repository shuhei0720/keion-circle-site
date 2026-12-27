export type EventChoice = { id: string; label: string }

/** 曲を入れるイベントを選ぶ欄 */
export function EventSelect({ events, defaultValue, emptyLabel }: { events: EventChoice[]; defaultValue: string; emptyLabel: string }) {
  return (
    <select id="song-event" name="eventId" defaultValue={defaultValue} style={{ width: 'auto', maxWidth: '100%' }}>
      <option value="">{emptyLabel}</option>
      {events.map((event) => (
        <option key={event.id} value={event.id}>
          {event.label}
        </option>
      ))}
    </select>
  )
}
