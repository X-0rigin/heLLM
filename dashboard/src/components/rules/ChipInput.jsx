import { useRef, useState } from 'react'

// Mono chips with remove buttons and an inline text input. Enter or comma adds;
// pasting a comma-separated list adds each; Backspace on an empty input removes
// the last chip. `existing` (lowercased) marks values that already have a rule.
export default function ChipInput({ id, values, onChange, placeholder, existing = [], invalid = false, describedBy }) {
  const [text, setText] = useState('')
  const input = useRef(null)

  const add = (raw) => {
    const next = [...values]
    raw.split(',').map(s => s.trim()).filter(Boolean).forEach(v => { if (!next.includes(v)) next.push(v) })
    onChange(next)
  }
  const onKeyDown = (e) => {
    if ((e.key === 'Enter' || e.key === ',') && text.trim()) { e.preventDefault(); add(text); setText('') }
    else if (e.key === 'Enter') e.preventDefault()
    else if (e.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1))
  }
  const onChangeText = (e) => {
    const v = e.target.value
    if (v.endsWith(',')) { add(v.slice(0, -1)); setText('') } else setText(v)
  }
  const onPaste = (e) => { e.preventDefault(); add(e.clipboardData.getData('text')); setText('') }

  return (
    <div className="ds-chip-box" onClick={() => input.current?.focus()} style={invalid ? { borderColor: 'var(--ds-block-bar)' } : undefined}>
      {values.map(v => {
        const dupe = existing.includes(v.toLowerCase())
        return (
          <span key={v} className="ds-mono" title={dupe ? 'A rule for this already exists' : undefined}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, background: dupe ? 'var(--ds-warn-bg)' : 'var(--ds-page)', border: '1px solid var(--ds-border)', borderRadius: 6, padding: '3px 4px 3px 8px' }}>
            <span>{v}</span>
            <button type="button" className="ds-ibtn" aria-label={`Remove ${v}`} style={{ width: 18, height: 18, borderRadius: 4 }}
              onClick={(e) => { e.stopPropagation(); onChange(values.filter(x => x !== v)) }}>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </span>
        )
      })}
      <input ref={input} id={id} value={text} onChange={onChangeText} onKeyDown={onKeyDown} onPaste={onPaste}
        onBlur={() => { if (text.trim()) { add(text); setText('') } }}
        placeholder={values.length ? '' : placeholder} aria-describedby={describedBy} aria-invalid={invalid || undefined}
        style={{ flex: 1, minWidth: 140, height: 28, border: 0, outline: 'none', background: 'transparent', font: '400 13px Inter, system-ui, sans-serif', color: 'var(--ds-ink)', padding: '0 4px' }} />
    </div>
  )
}
