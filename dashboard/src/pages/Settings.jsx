import { useState, useEffect } from 'react'
import { Clock } from 'lucide-react'
import api from '../lib/api'
import { useAuth } from '../lib/auth'
import Button from '../components/ui/Button'
import Switch from '../components/ui/Switch'
import Dialog from '../components/ui/Dialog'
import { Toast } from '../components/Controls'
import EnrolmentKeys from '../components/EnrolmentKeys'
import SectionCard from '../components/ui/SectionCard'
import { formatCreated } from '../components/rules/ruleModel'

const SECTIONS = [['general', 'General'], ['notifications', 'Notifications'], ['enrolment', 'Enrolment keys'], ['data', 'Data and reset']]
const ALERT_ROWS = [
  ['hard_block', 'Block', 'Blocked messages', 'A rule stopped a message from being sent', 'var(--ds-block-bg)', 'var(--ds-block-fg)'],
  ['warn', 'Warn', 'Warned messages', 'The user was shown a warning before sending', 'var(--ds-warn-bg)', 'var(--ds-warn-fg)'],
  ['redact', 'Redact', 'Redacted messages', 'Sensitive text was masked before sending', 'var(--ds-redact-bg)', 'var(--ds-redact-fg)'],
  ['silent_log', 'Log', 'Logged messages', 'Recorded silently, the user saw nothing', 'var(--ds-muted)', 'var(--ds-text-2)'],
]
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const formOf = (s) => ({
  org_name: s.org_name,
  notification_email: s.notification_email,
  alerts: Object.fromEntries(ALERT_ROWS.map(([k]) => [k, { ...s.alerts[k] }])),
})

function ConfirmByName({ title, body, confirmLabel, orgName, onClose, onConfirm }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const ok = typed.trim() === orgName.trim()
  async function go() {
    setBusy(true); setError(null)
    try { await onConfirm(typed.trim()); onClose() } catch (e) { setError(e.response?.data?.error || 'Something went wrong.'); setBusy(false) }
  }
  return (
    <Dialog title={title} width={480} onClose={onClose}
      footer={<><span /><div style={{ display: 'flex', gap: 8 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button className="danger" onClick={go} disabled={!ok || busy}>{busy ? 'Working…' : confirmLabel}</Button>
      </div></>}>
      <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--ds-text-2)' }}>{body}</p>
      <label htmlFor="confirm-org" className="ds-label" style={{ display: 'block', marginBottom: 8 }}>Type <span style={{ textTransform: 'none', letterSpacing: 0, color: 'var(--ds-ink)' }}>{orgName}</span> to confirm</label>
      <input id="confirm-org" className="ds-input" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" />
      {error && <p className="ds-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
    </Dialog>
  )
}

export default function Settings() {
  const { refreshUser } = useAuth()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(null) // 'violations' | 'rules'
  const [active, setActive] = useState('general')
  const [toast, setToast] = useState(null)

  const notify = (message, type = 'success') => { setToast({ message, type }); setTimeout(() => setToast(null), 3000) }

  useEffect(() => {
    api.get('/settings').then(({ data }) => { setSaved(data.settings); setForm(formOf(data.settings)) })
      .catch(() => setLoadError('Could not load settings.'))
  }, [])

  // Highlight the last section whose top has scrolled past the header.
  useEffect(() => {
    if (!form) return
    const onScroll = () => {
      let current = SECTIONS[0][0]
      for (const [id] of SECTIONS) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 120) current = id
      }
      // At the bottom of the page the last section is the one being read.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = SECTIONS.at(-1)[0]
      setActive(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [!!form]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError) return <div className="ds-content"><p role="alert" style={{ color: 'var(--ds-block-fg)' }}>{loadError}</p></div>
  if (!form) return <div className="ds-content"><p className="ds-caption">Loading…</p></div>

  const dirty = JSON.stringify(form) !== JSON.stringify(formOf(saved))
  const anyOn = ALERT_ROWS.some(([k]) => form.alerts[k].enabled)
  const needsDefault = ALERT_ROWS.some(([k]) => form.alerts[k].enabled && !form.alerts[k].email.trim())
  const setAlert = (k, patch) => setForm(f => ({ ...f, alerts: { ...f.alerts, [k]: { ...f.alerts[k], ...patch } } }))

  function validate() {
    const e = {}
    if (!form.org_name.trim()) e.org_name = 'Enter the organisation name.'
    const def = form.notification_email.trim()
    if (def && !EMAIL.test(def)) e.notification_email = 'Enter a valid email address.'
    else if (!def && needsDefault) e.notification_email = 'Required while an alert below has no recipient of its own.'
    for (const [k] of ALERT_ROWS) {
      const a = form.alerts[k].email.trim()
      if (form.alerts[k].enabled && a && !EMAIL.test(a)) e[k] = 'Enter a valid email address.'
    }
    return e
  }

  async function save() {
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      const { data } = await api.put('/settings', {
        org_name: form.org_name.trim(),
        notification_email: form.notification_email.trim(),
        alerts: Object.fromEntries(ALERT_ROWS.map(([k]) => [k, { enabled: form.alerts[k].enabled, email: form.alerts[k].email.trim() }])),
      })
      setSaved(data.settings); setForm(formOf(data.settings))
      refreshUser()
      notify('Settings saved')
    } catch (err) {
      const d = err.response?.data
      if (d?.field) setErrors({ [d.field.replace('alerts.', '')]: d.error })
      notify(d?.error || 'Could not save settings.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const by = saved.updated_by ? (saved.updated_by.email || saved.updated_by.name) : null

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Settings</h1>
          <p className="ds-caption" style={{ margin: 0, fontSize: 13 }}>Workspace configuration. Changes apply to every member once saved.</p>
        </div>
        <div className="ds-caption" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Clock size={14} aria-hidden="true" />
          <span>{saved.updated_at && by ? `Last saved ${formatCreated(saved.updated_at)} by ${by}` : saved.updated_at ? `Last saved ${formatCreated(saved.updated_at)}` : 'Not saved yet'}</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <nav aria-label="Settings sections" className="ds-subnav">
          {SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`} className={`ds-subnav-item${active === id ? ' on' : ''}`} aria-current={active === id ? 'true' : undefined}
              onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(id) }}>{label}</a>
          ))}
        </nav>

        <div style={{ flex: '1 1 560px', minWidth: 0, maxWidth: 860, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <SectionCard id="general" title="General" sub="How this workspace is named and where alerts go by default.">
            <div style={{ padding: '18px 22px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor="org-name" className="ds-label">Organisation name</label>
                <input id="org-name" className="ds-input" value={form.org_name} maxLength={255} onChange={e => setForm(f => ({ ...f, org_name: e.target.value }))} aria-invalid={!!errors.org_name || undefined} />
                {errors.org_name ? <span className="ds-error" role="alert">{errors.org_name}</span> : <span className="ds-caption">Shown in this console, the extension, invitations and alert emails.</span>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label htmlFor="alert-email" className="ds-label">Default alert email</label>
                <input id="alert-email" type="email" className="ds-input" value={form.notification_email} placeholder="security@company.com"
                  onChange={e => setForm(f => ({ ...f, notification_email: e.target.value }))} aria-invalid={!!errors.notification_email || undefined} />
                {errors.notification_email
                  ? <span className="ds-error" role="alert">{errors.notification_email}</span>
                  : <span className="ds-caption" style={{ color: needsDefault && !form.notification_email.trim() ? 'var(--ds-warn-fg)' : undefined }}>
                      {anyOn ? 'Required while any alert below has no recipient of its own.' : 'Used when an alert has no recipient of its own.'}
                    </span>}
              </div>
            </div>
          </SectionCard>

          <SectionCard id="notifications" title="Notifications" sub="Which actions send an email, and to whom. Emails never include the matched text, and each address gets at most one per action every 10 minutes.">
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {ALERT_ROWS.map(([k, chip, title, hint, bg, fg]) => {
                const a = form.alerts[k]
                return (
                  <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 22px', borderBottom: '1px solid var(--ds-hairline)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', borderRadius: 6, padding: '3px 8px', background: bg, color: fg, minWidth: 52, textAlign: 'center', boxSizing: 'border-box' }}>{chip}</span>
                      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, lineHeight: 1.3 }}>
                        <span style={{ fontSize: 13, fontWeight: 500 }}>{title}</span>
                        <span className="ds-caption">{hint}</span>
                      </div>
                      <Switch checked={a.enabled} onChange={v => setAlert(k, { enabled: v })} label={`Email on ${title.toLowerCase()}`} />
                    </div>
                    {a.enabled && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingLeft: 64, flexWrap: 'wrap' }}>
                        <input type="email" className="ds-input" style={{ maxWidth: 360 }} value={a.email} placeholder="Use the default alert email"
                          aria-label={`Recipient for ${title.toLowerCase()}`} onChange={e => setAlert(k, { email: e.target.value })} aria-invalid={!!errors[k] || undefined} />
                        {errors[k] ? <span className="ds-error" role="alert">{errors[k]}</span> : <span style={{ fontSize: 12, color: 'var(--ds-text-4)', whiteSpace: 'nowrap' }}>Leave empty to use the default</span>}
                      </div>
                    )}
                  </div>
                )
              })}
              <p className="ds-caption" style={{ margin: 0, padding: '12px 22px' }}>A rule set to notify Admin, or Admin + manager, also sends an alert for its matches when its action is off here.</p>
            </div>
          </SectionCard>

          <EnrolmentKeys showToast={notify} />

          <SectionCard id="data" danger title="Data and reset" sub="These actions cannot be undone. Each one asks you to type the organisation name to confirm.">
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {[
                ['violations', 'Clear all violations', 'Deletes every violation record. Charts and counts reset to zero. Rules are not affected.', 'Clear violations'],
                ['rules', 'Reset rules to defaults', 'Removes all rules and restores the starter set. Enforcement changes in every browser within a minute.', 'Reset rules'],
              ].map(([k, title, hint, btn], i) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 22px', borderTop: i ? '1px solid var(--ds-hairline)' : 0, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.3, minWidth: 0, flex: '1 1 300px' }}>
                    <span style={{ fontSize: 13, fontWeight: 500 }}>{title}</span>
                    <span className="ds-caption">{hint}</span>
                  </div>
                  <Button className="danger" onClick={() => setConfirm(k)}>{btn}</Button>
                </div>
              ))}
            </div>
          </SectionCard>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', background: 'var(--ds-surface)', border: '1px solid var(--ds-border)', borderRadius: 12, flexWrap: 'wrap' }}>
            <span role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: dirty ? 'var(--ds-warn-fg)' : 'var(--ds-text-3)' }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: dirty ? 'var(--ds-warn-bar)' : 'var(--ds-ok)' }} />
              {dirty ? 'Unsaved changes' : 'All changes saved'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {dirty && <Button onClick={() => { setForm(formOf(saved)); setErrors({}) }} disabled={saving}>Discard</Button>}
              <Button variant="primary" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
            </div>
          </div>
        </div>
      </div>

      {confirm === 'violations' && (
        <ConfirmByName title="Clear all violations" confirmLabel="Clear violations" orgName={saved.org_name} onClose={() => setConfirm(null)}
          body="Every violation record in this workspace is deleted, with its captured text. This cannot be undone."
          onConfirm={async (typed) => { const { data } = await api.delete('/violations/bulk', { data: { confirm: typed } }); notify(`${data.deleted} violation${data.deleted === 1 ? '' : 's'} deleted`) }} />
      )}
      {confirm === 'rules' && (
        <ConfirmByName title="Reset rules to defaults" confirmLabel="Reset rules" orgName={saved.org_name} onClose={() => setConfirm(null)}
          body="Every rule is deleted and the starter set is restored. Past violations keep their history."
          onConfirm={async (typed) => { const { data } = await api.post('/rules/reset', { confirm: typed }); notify(`Rules reset: ${data.removed} removed, ${data.restored} restored`) }} />
      )}
      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}
