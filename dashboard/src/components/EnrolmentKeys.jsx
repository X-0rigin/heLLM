import { useState, useEffect, useRef } from 'react'
import { Copy, Check, KeyRound, AlertTriangle, MoreHorizontal } from 'lucide-react'
import api from '../lib/api'
import Button from './ui/Button'
import Dialog from './ui/Dialog'
import SectionCard from './ui/SectionCard'
import { formatCreated } from './rules/ruleModel'
import { EXTENSION_ID, EXTENSION_UPDATE_URL } from '../lib/extension'

const KEY_PLACEHOLDER = '<enrolment key>'

function googleAdminPolicy(key) {
  return JSON.stringify({ enrolment_key: { Value: key } }, null, 2)
}
function intuneInstallPolicy() {
  return JSON.stringify({
    [EXTENSION_ID]: { installation_mode: 'force_installed', update_url: EXTENSION_UPDATE_URL },
  }, null, 2)
}
function intuneKeyPath() {
  return `HKLM\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${EXTENSION_ID}\\policy`
}

function CopyBlock({ text, label }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { setCopied(false) }
  }
  return (
    <div style={{ position: 'relative', border: '1px solid var(--ds-border)', borderRadius: 8, background: 'var(--ds-subtle)', marginBottom: 12 }}>
      <pre className="ds-mono" style={{ margin: 0, padding: '10px 40px 10px 12px', fontSize: 12, color: 'var(--ds-ink)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{text}</pre>
      <button type="button" className="ds-ibtn" onClick={copy} aria-label={copied ? 'Copied' : `Copy ${label}`} style={{ position: 'absolute', top: 4, right: 4, color: copied ? 'var(--ds-accent)' : undefined }}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  )
}

function Instructions({ plaintext }) {
  const key = plaintext || KEY_PLACEHOLDER
  const head = { margin: '0 0 6px' }
  const hint = { margin: '0 0 8px', fontSize: 12, color: 'var(--ds-text-3)' }
  return (
    <div>
      <p className="ds-label" style={head}>Google Admin</p>
      <p style={hint}>Apps, Chrome, Apps and extensions, Users and browsers. Add the extension by ID, set it to Force install, and paste this under Policy for extensions.</p>
      <CopyBlock text={googleAdminPolicy(key)} label="Google Admin policy" />
      <p className="ds-label" style={head}>Intune</p>
      <p style={hint}>Set the Chrome ExtensionSettings policy to this value to force install.</p>
      <CopyBlock text={intuneInstallPolicy()} label="Intune install policy" />
      <p style={hint}>ExtensionSettings does not carry the key. Deliver it as a string value named enrolment_key at this registry path, for example with a PowerShell script.</p>
      <CopyBlock text={intuneKeyPath()} label="registry path" />
      <p style={{ ...hint, margin: 0 }}>Employees must be signed in to their Chrome profile with the same email as their heLLM account.</p>
    </div>
  )
}

function RowMenu({ k, onRevoke }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="ds-ibtn" aria-label={`More actions for key ${k.label || k.id}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><MoreHorizontal size={16} /></button>
      {open && <div className="ds-menu" role="menu"><button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onRevoke() }}>Revoke key</button></div>}
    </div>
  )
}

const GRID = 'minmax(0,1.4fr) 200px 120px 48px'

export default function EnrolmentKeys({ showToast }) {
  const [keys, setKeys] = useState(null)
  const [label, setLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState(null) // plaintext, held only while the dialog is open
  const [revoking, setRevoking] = useState(null)
  const [showHelp, setShowHelp] = useState(false)

  const load = () => api.get('/enrolment-keys')
    .then(({ data }) => setKeys(data.keys))
    .catch(() => { setKeys([]); showToast('Could not load enrolment keys', 'error') })

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setCreating(true)
    try {
      const { data } = await api.post('/enrolment-keys', { label: label.trim() || null })
      setCreated(data.plaintext)
      setLabel('')
      await load()
    } catch (err) {
      showToast(err.response?.data?.error || 'Could not create the key', 'error')
    } finally {
      setCreating(false)
    }
  }

  const revoke = async () => {
    try {
      await api.delete(`/enrolment-keys/${revoking.id}`)
      showToast('Key revoked')
      await load()
    } catch {
      showToast('Could not revoke the key', 'error')
    } finally {
      setRevoking(null)
    }
  }

  const active = (keys ?? []).filter(k => !k.revoked_at)

  return (
    <SectionCard id="enrolment" title="Enrolment keys" sub="Sign employees on managed Chrome profiles in to the extension with no password."
      right={<button type="button" className="ds-link" aria-expanded={showHelp} onClick={() => setShowHelp(s => !s)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: '500 12px Inter, system-ui, sans-serif', whiteSpace: 'nowrap' }}>{showHelp ? 'Hide install instructions' : 'Install instructions'}</button>}>
      <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div role="note" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', borderRadius: 8, background: 'var(--ds-warn-bg)', color: 'var(--ds-warn-fg)', fontSize: 12, lineHeight: 1.5 }}>
          <AlertTriangle size={16} aria-hidden="true" style={{ flex: 'none', marginTop: 1 }} />
          <span>Anyone holding a key can sign in to the extension as any member, so treat it as a secret. Managed sessions can never open this console. To rotate: create a new key, push it, then revoke the old one.</span>
        </div>
        {showHelp && <div style={{ borderTop: '1px solid var(--ds-hairline)', paddingTop: 16 }}><Instructions plaintext={null} /></div>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input aria-label="Key label" className="ds-input" value={label} onChange={e => setLabel(e.target.value)} maxLength={100} placeholder="Label, for example Google Admin rollout" />
          <Button variant="primary" onClick={create} disabled={creating}><KeyRound size={15} aria-hidden="true" />{creating ? 'Creating…' : 'Create key'}</Button>
        </div>
        <div style={{ border: '1px solid var(--ds-hairline)', borderRadius: 8, overflow: 'hidden' }}>
          <div role="table" aria-label="Enrolment keys">
            <div role="row" className="ds-label" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '8px 14px', background: 'var(--ds-subtle)', borderBottom: '1px solid var(--ds-hairline)', letterSpacing: '0.06em' }}>
              <span role="columnheader">Label</span><span role="columnheader">Created</span><span role="columnheader">Status</span><span role="columnheader" className="ds-sr-only">Actions</span>
            </div>
            {keys === null ? (
              <p className="ds-caption" style={{ margin: 0, padding: '12px 14px' }}>Loading…</p>
            ) : keys.length === 0 ? (
              <p className="ds-caption" style={{ margin: 0, padding: '12px 14px' }}>No enrolment keys yet.</p>
            ) : keys.map((k, i) => (
              <div key={k.id} role="row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '12px 14px', fontSize: 13, borderTop: i ? '1px solid var(--ds-hairline)' : 0 }}>
                <span role="cell" style={{ fontWeight: 500, color: k.revoked_at ? 'var(--ds-text-3)' : 'var(--ds-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.label || `Key ${k.id}`}</span>
                <span role="cell" className="ds-caption">{formatCreated(k.created_at)}{k.created_by_email ? ` by ${k.created_by_email}` : ''}</span>
                <span role="cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ds-text-2)' }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: k.revoked_at ? '#CDD3CF' : 'var(--ds-ok)' }} />
                  {k.revoked_at ? `Revoked ${new Date(k.revoked_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Active'}
                </span>
                <span role="cell" style={{ display: 'flex', justifyContent: 'flex-end' }}>{!k.revoked_at && <RowMenu k={k} onRevoke={() => setRevoking(k)} />}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {created && (
        <Dialog title="Copy your enrolment key" helper="This is the only time the key is shown. heLLM stores only a hash of it." width={640} onClose={() => setCreated(null)}
          footer={<><span /><Button variant="primary" onClick={() => setCreated(null)}>Done</Button></>}>
          <CopyBlock text={created} label="enrolment key" />
          <Instructions plaintext={created} />
        </Dialog>
      )}

      {revoking && (
        <Dialog title="Revoke this key?" width={480} onClose={() => setRevoking(null)}
          footer={<><span /><div style={{ display: 'flex', gap: 8 }}><Button onClick={() => setRevoking(null)}>Cancel</Button><Button className="danger" onClick={revoke}>Revoke</Button></div></>}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
            Sessions enrolled with “{revoking.label || `Key ${revoking.id}`}” end immediately ({active.length - 1} other active key{active.length === 2 ? '' : 's'} remain). Browsers without a newer key fall back to the sign-in screen.
          </p>
        </Dialog>
      )}
    </SectionCard>
  )
}
