const CHOICES = [
  { value: 'yes', label: 'あり', selects: true },
  { value: 'no', label: 'なし', selects: false },
  { value: '', label: '未定', selects: null },
]

/** 懇親会のありなしを選ぶ欄（name は afterParty） */
export function AfterPartyChoice({ defaultValue }: { defaultValue: boolean | null }) {
  return (
    <div role="radiogroup" aria-label="懇親会" style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
      {CHOICES.map(({ value, label, selects }) => (
        <label key={value} className="check">
          <input type="radio" name="afterParty" value={value} defaultChecked={defaultValue === selects} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  )
}
