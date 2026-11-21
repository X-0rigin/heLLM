import { useMemo, useState } from 'react'
import api from '../../lib/api'
import Dialog from '../ui/Dialog'
import Button from '../ui/Button'
import Switch from '../ui/Switch'
import { parseCsv } from '../../lib/csv'
import { ROLE_LABEL } from './userModel'

const MAX_ROWS = 500
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ROLES = ['employee', 'manager', 'admin']

// Rows from CSV text. A header row (with an "email" column) sets the column
// order; without one the columns are email, name, role.
function readRows(text) {
  const table = parseCsv(text)
  if (!table.length) return []
  const head = table[0].map(h => h.toLowerCase())
  const hasHeader = head.includes('email')
  const col = hasHeader
    ? { email: head.indexOf('email'), name: head.findIndex(h => h === 'name' || h === 'full name'), role: head.indexOf('role') }
    : { email: 0, name: 1, role: 2 }
  const seen = new Set()
  return (hasHeader ? table.slice(1) : table).map((r, i) => {
    const email = (r[col.email] || '').toLowerCase()
    const name = col.name >= 0 ? (r[col.name] || '') : ''
    const rawRole = col.role >= 0 ? (r[col.role] || '').toLowerCase() : ''
    const role = rawRole || 'employee'
    let problem = null
    if (!EMAIL.test(email)) problem = 'Not a valid email'
    else if (!ROLES.includes(role)) problem = `Role must be ${ROLES.join(', ')}`
    else if (seen.has(email)) problem = 'Listed twice'
    seen.add(email)
    return { line: i + 1, email, name, role, problem }
  })
}

export default function ImportUsersDialog({ onClose, onDone }) {
  const [text, setText] = useState('')
  const [sendInvite, setSendInvite] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const rows = useMemo(() => readRows(text), [text])
  const problems = rows.filter(r => r.problem)

  async function onFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    if (f.size > 1024 * 1024) { setError('That file is larger than 1 MB.'); return }
    setText(await f.text())
    setError(null)
  }

  async function submit() {
    if (!rows.length) { setError('Add at least one row.'); return }
    if (rows.length > MAX_ROWS) { setError(`Import up to ${MAX_ROWS} users at a time.`); return }
    if (problems.length) { setError(`Fix ${problems.length} row${problems.length === 1 ? '' : 's'} first.`); return }
    setSaving(true); setError(null)
    try {
      const { data } = await api.post('/users/import', {
        users: rows.map(r => ({ email: r.email, name: r.name || null, role: r.role })),
        send_invite: sendInvite,
      })
      const parts = [`${data.created.length} added`]
      if (data.invited) parts.push(`${data.invited} invited`)
      if (data.skipped.length) parts.push(`${data.skipped.length} already had an account`)
      onDone(parts.join(', '), data.credentials.length ? data.credentials : null)
      onClose()
    } catch (err) {
      const d = err.response?.data
      setError(d?.problems ? `Row ${d.problems[0].row}: ${d.problems[0].error}` : d?.error || 'Could not import users.')
      setSaving(false)
    }
  }

  return (
    <Dialog title="Import users" width={640} onClose={onClose}
      helper="Paste CSV or choose a file. Columns: email, name, role. Name and role are optional; role defaults to employee."
      footer={<><span className="ds-caption">{rows.length ? `${rows.length} row${rows.length === 1 ? '' : 's'}${problems.length ? `, ${problems.length} to fix` : ''}` : ''}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={onClose} style={{ height: 38, padding: '0 16px' }}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={saving} style={{ height: 38, padding: '0 16px' }}>{saving ? 'Importing…' : `Import${rows.length ? ` ${rows.length}` : ''}`}</Button>
        </div></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="import-csv" className="ds-label">CSV</label>
          <textarea id="import-csv" className="ds-input mono" rows={5} value={text} onChange={e => { setText(e.target.value); setError(null) }}
            placeholder={'email,name,role\nalice@company.com,Alice Johnson,employee'} style={{ height: 'auto', padding: '10px 12px', resize: 'vertical' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label className="ds-btn sm" style={{ cursor: 'pointer' }}>
              Choose file
              <input type="file" accept=".csv,text/csv" onChange={onFile} className="ds-sr-only" />
            </label>
            <span className="ds-caption">Up to {MAX_ROWS} users.</span>
          </div>
        </div>

        {rows.length > 0 && (
          <div style={{ border: '1px solid var(--ds-border)', borderRadius: 8, maxHeight: 220, overflowY: 'auto' }}>
            <div role="table" aria-label="Rows to import" style={{ fontSize: 12 }}>
              {rows.slice(0, 200).map(r => (
                <div key={r.line} role="row" style={{ display: 'grid', gridTemplateColumns: '32px minmax(0,1.4fr) minmax(0,1fr) 80px minmax(0,1fr)', gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--ds-hairline)', background: r.problem ? 'var(--ds-block-bg)' : undefined }}>
                  <span role="cell" className="ds-num" style={{ color: 'var(--ds-text-4)' }}>{r.line}</span>
                  <span role="cell" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.email || '—'}</span>
                  <span role="cell" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--ds-text-2)' }}>{r.name || '—'}</span>
                  <span role="cell" style={{ color: 'var(--ds-text-2)' }}>{ROLE_LABEL[r.role] ?? r.role}</span>
                  <span role="cell" style={{ color: 'var(--ds-block-fg)' }}>{r.problem}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', border: '1px solid var(--ds-border)', borderRadius: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 13, fontWeight: 500 }}>Send invitation emails</span>
            <span className="ds-caption">Emails that already have an account are skipped.</span>
          </div>
          <Switch checked={sendInvite} onChange={setSendInvite} label="Send invitation emails" />
        </div>
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--ds-block-fg)', background: 'var(--ds-block-bg)', borderRadius: 8, padding: '10px 12px' }}>{error}</div>}
      </div>
    </Dialog>
  )
}
