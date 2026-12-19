import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import api from '../lib/api'
import { useAuth } from '../lib/auth'
import Button from '../components/ui/Button'
import SegmentControl from '../components/ui/SegmentControl'

// Owner-only: messages sent through the hellm.io contact form, newest first,
// with a handled flag. The API answers 404 to anyone who is not a platform owner.

const FILTERS = [
  { value: 'open', label: 'Open' },
  { value: 'handled', label: 'Handled' },
  { value: 'all', label: 'All' },
]

const fmtWhen = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export default function ContactRequests() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [filter, setFilter] = useState('open')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  const load = useCallback(() => {
    api.get('/owner/contact-messages')
      .then(r => { setData(r.data); setError('') })
      .catch(() => setError('Could not load contact requests.'))
  }, [])

  useEffect(() => { if (user?.is_platform_owner) load() }, [user?.is_platform_owner, load])

  if (user && !user.is_platform_owner) return <Navigate to="/dashboard" replace />

  async function setHandled(id, handled) {
    setBusy(id)
    try {
      await api.patch(`/owner/contact-messages/${id}`, { handled })
      load()
    } catch {
      setError('Could not update that request.')
    } finally {
      setBusy(null)
    }
  }

  const shown = (data?.messages ?? []).filter(m =>
    filter === 'all' ? true : filter === 'open' ? !m.handled_at : !!m.handled_at)

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Contact requests</h1>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ds-text-3)' }}>
            Messages sent through the contact form on hellm.io.{data ? ` ${data.open} open.` : ''} Visible only to platform owners.
          </p>
        </div>
        <SegmentControl label="Show" options={FILTERS} value={filter} onChange={setFilter} />
      </div>

      {error && <p role="alert" className="ds-caption" style={{ margin: 0 }}>{error}</p>}
      {!data && !error && <p className="ds-caption" style={{ margin: 0 }}>Loading…</p>}

      {data && shown.length === 0 && (
        <div className="ds-card" style={{ padding: '18px 22px' }}>
          <p className="ds-caption" style={{ margin: 0 }}>
            {filter === 'open' ? 'No open requests. Nice.' : filter === 'handled' ? 'Nothing handled yet.' : 'No contact requests yet.'}
          </p>
        </div>
      )}

      {shown.map(m => (
        <article key={m.id} aria-label={`Message from ${m.name}`} className="ds-card"
          style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 10, opacity: m.handled_at ? 0.75 : 1 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <span style={{ fontWeight: 600 }}>{m.name}{m.company ? <span style={{ fontWeight: 400, color: 'var(--ds-text-3)' }}> · {m.company}</span> : null}</span>
              <a className="ds-link" href={`mailto:${m.email}?subject=${encodeURIComponent(`Re: your ${m.topic} enquiry`)}`}>{m.email}</a>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="ds-term">{m.topic}</span>
              <time dateTime={m.created_at} className="ds-caption">{fmtWhen(m.created_at)}</time>
            </div>
          </div>
          <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.55 }}>{m.message}</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {m.handled_at
              ? <>
                  <span className="ds-caption">Handled {fmtWhen(m.handled_at)}</span>
                  <Button onClick={() => setHandled(m.id, false)} disabled={busy === m.id}>Reopen</Button>
                </>
              : <Button variant="primary" onClick={() => setHandled(m.id, true)} disabled={busy === m.id}>Mark handled</Button>}
          </div>
        </article>
      ))}

      {data && data.messages.length === data.limit && (
        <p className="ds-caption" style={{ margin: 0 }}>Showing the latest {data.limit} messages.</p>
      )}
    </div>
  )
}
