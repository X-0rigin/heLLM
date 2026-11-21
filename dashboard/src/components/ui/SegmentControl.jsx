// options: [{ value, label }]. Rendered as a radio group of buttons.
export default function SegmentControl({ options, value, onChange, label }) {
  return (
    <div className="ds-seg-group" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value}
          className={`ds-seg${value === o.value ? ' on' : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
