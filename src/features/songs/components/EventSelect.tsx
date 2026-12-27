export type EventChoice = { id: string; title: string; label: string }

type Props = {
  events: EventChoice[]
  defaultValue: string
  emptyLabel: string
  onPick?: (event: EventChoice | undefined) => void
}

/** 曲を入れるライブを選ぶ欄 */
export function EventSelect({ events, defaultValue, emptyLabel, onPick }: Props) {
  return (
    <select id="song-event" name="eventId" defaultValue={defaultValue} onChange={(change) => onPick?.(events.find((event) => event.id === change.target.value))} style={{ width: '100%' }}>
      <option value="">{emptyLabel}</option>
      {events.map((event) => (
        <option key={event.id} value={event.id}>
          {event.label}
        </option>
      ))}
    </select>
  )
}
