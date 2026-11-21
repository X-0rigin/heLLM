import { useState } from 'react'
import api from '../../lib/api'
import Dialog from '../ui/Dialog'
import Button from '../ui/Button'
import { ACCESS, LetterTile, cleanDomain, isHostname, isCovered } from './platformModel'

// Add a platform, or edit one (`platform` given). Calls onSaved(llm, message).
export default function PlatformDialog({ platform, onClose, onSaved }) {
  const isEdit = !!platform
  const [name, setName] = useState(platform?.name || '')
  const [domain, setDomain] = useState(platform?.domain || '')
  const [status, setStatus] = useState(platform?.status || 'allowed')
  const [onBlock, setOnBlock] = useState(platform?.action_on_block === 'redirect' ? 'redirect' : 'hard_block')
  const [redirect, setRedirect] = useState(platform?.redirect_to || '')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const host = cleanDomain(domain)
  const covered = isCovered(host)

  function validate() {
    const e = {}
    if (!name.trim()) e.name = 'Enter a name.'
    if (!isHostname(host)) e.domain = 'Enter a domain such as chat.mistral.ai.'
    if (status === 'blocked' && onBlock === 'redirect') {
      try { const u = new URL(redirect.trim()); if (!/^https?:$/.test(u.protocol)) throw new Error() }
      catch { e.redirect = 'Enter a full http or https address.' }
    }
    return e
  }

  async function save(e) {
    e?.preventDefault()
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return
    const body = { name: name.trim(), domain: host, status }
    if (status === 'blocked') {
      body.action_on_block = onBlock
      body.redirect_to = onBlock === 'redirect' ? redirect.trim() : null
    }
    setSaving(true)
    try {
      const { data } = isEdit ? await api.patch(`/llms/${platform.id}`, body) : await api.post('/llms', body)
      onSaved(data.llm, isEdit ? 'Platform saved' : `${data.llm.name} added`)
      onClose()
    } catch (err) {
      const d = err.response?.data
      setErrors(err.response?.status === 409 ? { domain: d?.error } : { form: d?.error || 'Could not save the platform.' })
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <>
      <span />
      <div style={{ display: 'flex', gap: 8 }}>
        <Button onClick={onClose} style={{ height: 38, padding: '0 16px' }}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving} style={{ height: 38, padding: '0 16px' }}>
          {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add platform'}
        </Button>
      </div>
    </>
  )

  return (
    <Dialog title={isEdit ? 'Edit platform' : 'Add platform'} width={560} onClose={onClose} footer={footer}
      helper={isEdit ? 'Changes reach every connected browser within a minute.' : 'heLLM will watch this domain in every connected browser.'}>
      <form onSubmit={save} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.4fr)', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <label htmlFor="llm-name" className="ds-label">Name</label>
              <input id="llm-name" className="ds-input" value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="Mistral" aria-invalid={!!errors.name || undefined} />
              {errors.name && <span className="ds-error" role="alert">{errors.name}</span>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <label htmlFor="llm-domain" className="ds-label">Domain</label>
              <input id="llm-domain" className="ds-input mono" value={domain} onChange={e => setDomain(e.target.value)} placeholder="chat.mistral.ai" aria-describedby="llm-domain-hint" aria-invalid={!!errors.domain || undefined} />
              {errors.domain && <span className="ds-error" role="alert">{errors.domain}</span>}
            </div>
          </div>
          <span id="llm-domain-hint" className="ds-caption">Every page on this domain and its subdomains is matched. A pasted address is trimmed to its domain.</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', border: '1px dashed var(--ds-control)', borderRadius: 10, background: 'var(--ds-subtle)' }}>
            <LetterTile name={name || 'M'} />
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.3 }}>
              <span style={{ fontWeight: 500 }}>{name.trim() || 'Platform name'}</span>
              <span className="ds-mono" style={{ fontSize: 11, color: 'var(--ds-text-3)' }}>{host || 'domain'}</span>
            </span>
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 11, color: 'var(--ds-text-4)' }}>How it will appear in the list</span>
          </div>
          {host && isHostname(host) && !covered && (
            <span role="note" style={{ fontSize: 12, color: 'var(--ds-warn-fg)', background: 'var(--ds-warn-bg)', borderRadius: 8, padding: '8px 10px' }}>
              The browser extension does not run on {host} yet, so access and rules are not enforced there. It is saved and listed so you can track it.
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="ds-label">Access for everyone</span>
          <div role="radiogroup" aria-label="Access for everyone" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
            {ACCESS.map(a => (
              <button key={a.value} type="button" role="radio" aria-checked={status === a.value} className={`ds-tile${status === a.value ? ' on' : ''}`} onClick={() => setStatus(a.value)}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 600 }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: a.dot }} />{a.label}
                </span>
                <span style={{ fontSize: 11, color: 'var(--ds-text-3)', lineHeight: 1.3 }}>{a.hint}</span>
              </button>
            ))}
          </div>
        </div>

        {status === 'blocked' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="ds-label">When blocked</span>
            <div className="ds-seg-wide" role="radiogroup" aria-label="When blocked">
              {[['hard_block', 'Show block page'], ['redirect', 'Redirect to an approved tool']].map(([v, l]) => (
                <button key={v} type="button" role="radio" aria-checked={onBlock === v} className={`ds-seg${onBlock === v ? ' on' : ''}`} onClick={() => setOnBlock(v)}>{l}</button>
              ))}
            </div>
            {onBlock === 'redirect' && (
              <>
                <input aria-label="Redirect address" className="ds-input mono" value={redirect} onChange={e => setRedirect(e.target.value)} placeholder="https://ai.yourcompany.com" aria-invalid={!!errors.redirect || undefined} />
                {errors.redirect && <span className="ds-error" role="alert">{errors.redirect}</span>}
              </>
            )}
          </div>
        )}

        {errors.form && <div role="alert" style={{ fontSize: 13, color: 'var(--ds-block-fg)', background: 'var(--ds-block-bg)', borderRadius: 8, padding: '10px 12px' }}>{errors.form}</div>}
      </form>
    </Dialog>
  )
}
