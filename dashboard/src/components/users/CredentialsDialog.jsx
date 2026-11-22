import { useState } from 'react'
import Dialog from '../ui/Dialog'
import Button from '../ui/Button'

// Shown once when an account was created without an invitation email. The
// temporary passwords exist only in this dialog; closing it discards them.
export default function CredentialsDialog({ credentials, onClose }) {
  const [copied, setCopied] = useState(false)
  const text = credentials.map(c => `${c.email}\t${c.tempPassword}`).join('\n')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true) } catch { setCopied(false) }
  }
  return (
    <Dialog title={credentials.length === 1 ? 'Share these sign-in details' : `Share sign-in details for ${credentials.length} users`} width={520} onClose={onClose}
      helper="These could not be emailed. They will be asked to choose a new password at their next sign-in."
      footer={<><span className="ds-caption">These are not shown again.</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={copy}>{copied ? 'Copied' : 'Copy all'}</Button>
          <Button variant="primary" onClick={onClose}>Done</Button>
        </div></>}>
      <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--ds-border)', borderRadius: 8, maxHeight: 320, overflowY: 'auto' }}>
        {credentials.map((c, i) => (
          <div key={c.email} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 12, padding: '10px 12px', borderTop: i ? '1px solid var(--ds-hairline)' : 0, fontSize: 13 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.email}</span>
            <span className="ds-mono" style={{ fontSize: 12 }}>{c.tempPassword}</span>
          </div>
        ))}
      </div>
      <p className="ds-caption" style={{ margin: '12px 0 0' }}>Send them privately, not in a shared channel.</p>
    </Dialog>
  )
}
