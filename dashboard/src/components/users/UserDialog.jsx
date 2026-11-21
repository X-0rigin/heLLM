import { useState } from 'react'
import api from '../../lib/api'
import Dialog from '../ui/Dialog'
import Button from '../ui/Button'
import Switch from '../ui/Switch'
import GroupChips from './GroupChips'
import { ROLE_TILES } from './userModel'

// Add a member, or edit one (`user` given). onSaved(message, credentials?).
export default function UserDialog({ user, groups, onClose, onSaved, onImport }) {
  const isEdit = !!user
  const isOwner = user?.role === 'owner'
  const [email, setEmail] = useState(user?.email || '')
  const [name, setName] = useState(user?.name || '')
  const [role, setRole] = useState(isOwner ? 'owner' : user?.role || 'employee')
  const [groupIds, setGroupIds] = useState(new Set((user?.groups ?? []).map(g => g.id)))
  const [sendInvite, setSendInvite] = useState(true)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  async function save(e) {
    e?.preventDefault()
    const found = {}
    if (!isEdit && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) found.email = 'Enter a valid work email.'
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      if (isEdit) {
        const body = { name: name.trim(), group_ids: [...groupIds] }
        if (!isOwner && role !== user.role) body.role = role
        await api.patch(`/users/${user.id}`, body)
        onSaved('User saved')
      } else {
        const { data } = await api.post('/users', { email: email.trim(), name: name.trim() || null, role, group_ids: [...groupIds], send_invite: sendInvite })
        onSaved(data.emailSent ? `Invitation sent to ${data.user.email}` : `${data.user.email} added`,
          data.tempPassword ? [{ email: data.user.email, tempPassword: data.tempPassword }] : null)
      }
      onClose()
    } catch (err) {
      const d = err.response?.data
      setErrors(err.response?.status === 409 && !isEdit ? { email: d?.error } : { form: d?.error || 'Could not save the user.' })
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <>
      {!isEdit && onImport
        ? <button type="button" className="ds-link" onClick={onImport} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: '500 13px Inter, system-ui, sans-serif' }}>Add several at once</button>
        : <span />}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button onClick={onClose} style={{ height: 38, padding: '0 16px' }}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving} style={{ height: 38, padding: '0 16px' }}>{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add user'}</Button>
      </div>
    </>
  )

  return (
    <Dialog title={isEdit ? 'Edit user' : 'Add user'} width={560} onClose={onClose} footer={footer}
      helper={isEdit ? user.email : 'Rules apply as soon as the extension signs in with this email.'}>
      <form onSubmit={save} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <label htmlFor="u-email" className="ds-label">Work email</label>
              <input id="u-email" type="email" className="ds-input" value={email} onChange={e => setEmail(e.target.value)} disabled={isEdit}
                placeholder="name@company.com" aria-invalid={!!errors.email || undefined} style={isEdit ? { background: 'var(--ds-subtle)', color: 'var(--ds-text-2)' } : undefined} />
              {errors.email && <span className="ds-error" role="alert">{errors.email}</span>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <label htmlFor="u-name" className="ds-label">Full name <span style={{ fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--ds-text-4)' }}>(optional)</span></label>
              <input id="u-name" className="ds-input" value={name} maxLength={255} onChange={e => setName(e.target.value)} placeholder="Alice Johnson" />
            </div>
          </div>
          {!isEdit && <span className="ds-caption">Must match the account they use to sign in to the browser extension.</span>}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="ds-label">Role</span>
          {isOwner ? (
            <p className="ds-caption" style={{ margin: 0, padding: '10px 12px', border: '1px solid var(--ds-border)', borderRadius: 8 }}>Owner of this workspace. Ownership is managed from Settings.</p>
          ) : (
            <>
              <div role="radiogroup" aria-label="Role" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                {ROLE_TILES.map(([v, l, hint]) => (
                  <button key={v} type="button" role="radio" aria-checked={role === v} className={`ds-tile${role === v ? ' on' : ''}`} onClick={() => setRole(v)} style={{ minHeight: 66 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{l}</span>
                    <span style={{ fontSize: 11, color: 'var(--ds-text-3)', lineHeight: 1.3 }}>{hint}</span>
                  </button>
                ))}
              </div>
              <span className="ds-caption">Owner is assigned from Settings and cannot be chosen here.</span>
            </>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="u-groups" className="ds-label">Groups <span style={{ fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--ds-text-4)' }}>(optional)</span></label>
          <GroupChips id="u-groups" groups={groups} value={groupIds} onChange={setGroupIds} />
          <span className="ds-caption">Groups let you scope rules, carry access and manager visibility to a team.</span>
        </div>

        {!isEdit && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', border: '1px solid var(--ds-border)', borderRadius: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>Send invitation email</span>
              <span className="ds-caption">{sendInvite ? 'Includes a temporary password and sign-in steps.' : 'You will see a temporary password to share yourself.'}</span>
            </div>
            <Switch checked={sendInvite} onChange={setSendInvite} label="Send invitation email" />
          </div>
        )}

        {errors.form && <div role="alert" style={{ fontSize: 13, color: 'var(--ds-block-fg)', background: 'var(--ds-block-bg)', borderRadius: 8, padding: '10px 12px' }}>{errors.form}</div>}
      </form>
    </Dialog>
  )
}
