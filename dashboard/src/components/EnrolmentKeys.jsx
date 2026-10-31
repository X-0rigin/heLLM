import { useState, useEffect } from 'react'
import { Copy, Check, KeyRound } from 'lucide-react'
import api from '../lib/api'
import Modal from './Modal'
import { SectionHeading } from './Controls'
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

function CopyBlock({ text }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="relative rounded-lg mb-3" style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)' }}>
      <pre className="font-mono text-xs px-3 py-2.5 pr-10" style={{ color: 'var(--t2)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 }}>{text}</pre>
      <button type="button" onClick={copy} aria-label="Copy" className="absolute top-2 right-2"
              style={{ color: copied ? 'var(--accent)' : 'var(--t4)', background: 'none', border: 'none', cursor: 'pointer' }}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  )
}

function Instructions({ plaintext }) {
  const key = plaintext || KEY_PLACEHOLDER
  const label = 'text-[11px] uppercase tracking-widest font-medium mb-1.5'
  const hint = 'text-[11px] leading-relaxed mb-2'
  return (
    <>
      <p className={label} style={{ color: 'var(--t4)' }}>Google Admin</p>
      <p className={hint} style={{ color: 'var(--t4)' }}>
        Apps, Chrome, Apps and extensions, Users and browsers. Add the extension by ID,
        set it to Force install, and paste this under Policy for extensions.
      </p>
      <CopyBlock text={googleAdminPolicy(key)} />
      <p className={label} style={{ color: 'var(--t4)' }}>Intune</p>
      <p className={hint} style={{ color: 'var(--t4)' }}>
        Set the Chrome ExtensionSettings policy to this value to force install.
      </p>
      <CopyBlock text={intuneInstallPolicy()} />
      <p className={hint} style={{ color: 'var(--t4)' }}>
        ExtensionSettings does not carry the key. Deliver it as a string value named
        enrolment_key at this registry path, for example with a PowerShell script.
      </p>
      <CopyBlock text={intuneKeyPath()} />
      <p className={hint} style={{ color: 'var(--t5)' }}>
        Employees must be signed in to their Chrome profile with the same email as their heLLM account.
      </p>
    </>
  )
}

export default function EnrolmentKeys({ showToast }) {
  const [keys, setKeys]         = useState(null)
  const [label, setLabel]       = useState('')
  const [creating, setCreating] = useState(false)
  const [created, setCreated]   = useState(null)   // plaintext, held only while the modal is open
  const [revoking, setRevoking] = useState(null)

  const load = () => api.get('/enrolment-keys')
    .then(({ data }) => setKeys(data.keys))
    .catch(() => { setKeys([]); showToast('Failed to load enrolment keys', 'error') })

  useEffect(() => { load() }, [])

  const create = async () => {
    setCreating(true)
    try {
      const { data } = await api.post('/enrolment-keys', { label: label.trim() || null })
      setCreated(data.plaintext)
      setLabel('')
      await load()
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to create key', 'error')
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
      showToast('Failed to revoke key', 'error')
    } finally {
      setRevoking(null)
    }
  }

  const active = (keys ?? []).filter(k => !k.revoked_at)

  return (
    <div className="card p-6">
      <SectionHeading>Enrolment</SectionHeading>
      <p className="text-[11px] leading-relaxed mb-4" style={{ color: 'var(--t4)' }}>
        Signs employees on managed Chrome profiles in to the extension with no password.
        Managed sessions can never open the console. Anyone holding a key can sign in to the
        extension as any member, so treat it as a secret. To rotate, add a new key, push it,
        then revoke the old one.
      </p>

      <div className="flex gap-2 mb-4">
        <input value={label} onChange={e => setLabel(e.target.value)} maxLength={100}
               placeholder="Label, for example Google Admin rollout" className="field-input" />
        <button type="button" onClick={create} disabled={creating}
                className="px-4 py-1.5 rounded-lg text-sm font-semibold flex items-center gap-2 disabled:opacity-70 flex-shrink-0"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', cursor: 'pointer' }}>
          <KeyRound size={13} /> {creating ? 'Creating…' : 'Create key'}
        </button>
      </div>

      {keys !== null && keys.length === 0 && (
        <p className="text-xs mb-4" style={{ color: 'var(--t4)' }}>No enrolment keys yet.</p>
      )}
      {(keys ?? []).map(k => (
        <div key={k.id} className="flex items-center justify-between py-2.5" style={{ borderTop: '1px solid var(--border)' }}>
          <div style={{ minWidth: 0 }}>
            <p className="text-sm truncate" style={{ color: k.revoked_at ? 'var(--t4)' : 'var(--t1)' }}>{k.label || `Key ${k.id}`}</p>
            <p className="text-[11px]" style={{ color: 'var(--t4)' }}>
              Created {new Date(k.created_at).toLocaleDateString()}
              {k.created_by_email ? ` by ${k.created_by_email}` : ''}
              {k.revoked_at ? ` · Revoked ${new Date(k.revoked_at).toLocaleDateString()}` : ''}
            </p>
          </div>
          {!k.revoked_at && (
            <button type="button" onClick={() => setRevoking(k)} className="px-3 py-1 rounded-lg text-xs font-medium flex-shrink-0"
                    style={{ border: '1px solid #ef4444', color: '#ef4444', background: 'transparent', cursor: 'pointer' }}>
              Revoke
            </button>
          )}
        </div>
      ))}

      <details className="mt-4">
        <summary className="text-xs font-medium cursor-pointer mb-3" style={{ color: 'var(--t3)' }}>Install instructions</summary>
        <Instructions plaintext={null} />
      </details>

      {created && (
        <Modal title="Copy your enrolment key" wide onClose={() => setCreated(null)}>
          <div style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          <p className="text-sm mb-3 leading-relaxed" style={{ color: 'var(--t3)' }}>
            This is the only time the key is shown. heLLM stores only a hash of it.
          </p>
          <CopyBlock text={created} />
          <Instructions plaintext={created} />
          <div className="flex justify-end">
            <button type="button" onClick={() => setCreated(null)} className="modal-btn-save">Done</button>
          </div>
          </div>
        </Modal>
      )}

      {revoking && (
        <Modal title="Revoke this key?" onClose={() => setRevoking(null)}>
          <p className="text-sm mb-5 leading-relaxed" style={{ color: 'var(--t3)' }}>
            Sessions enrolled with "{revoking.label || `Key ${revoking.id}`}" end immediately
            ({active.length - 1} other active key{active.length === 2 ? '' : 's'} remain). Browsers
            without a newer key fall back to the sign-in screen.
          </p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setRevoking(null)} className="modal-btn-cancel">Cancel</button>
            <button type="button" onClick={revoke} className="modal-btn-save" style={{ background: '#ef4444', borderColor: '#ef4444' }}>Revoke</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
