import { useEffect, useState } from 'react'
import api from '../../lib/api'

// Picks the group or user a rule applies to. Loads its list on first use.
export default function ScopeTargetSelect({ id, scope, value, onChange, invalid }) {
  const [options, setOptions] = useState(null)

  useEffect(() => {
    let alive = true
    setOptions(null)
    const req = scope === 'group'
      ? api.get('/groups').then(({ data }) => (data.groups || []).map(g => ({ id: g.id, label: g.name })))
      : api.get('/users').then(({ data }) => (data.users || []).filter(u => u.status !== 'inactive').map(u => ({ id: u.id, label: u.name ? `${u.name} (${u.email})` : u.email })))
    req.then(o => { if (alive) setOptions(o) }).catch(() => { if (alive) setOptions([]) })
    return () => { alive = false }
  }, [scope])

  return (
    <select id={id} className="ds-select" value={value ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}
      aria-invalid={invalid || undefined} style={{ width: '100%', height: 40, ...(invalid ? { borderColor: 'var(--ds-block-bar)' } : {}) }}>
      <option value="">{options === null ? 'Loading…' : options.length === 0 ? `No ${scope}s yet` : `Choose a ${scope}`}</option>
      {(options || []).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  )
}
