import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, User, KeyRound, LifeBuoy, Eye, EyeOff, X, Check } from 'lucide-react'
import api from '../lib/api'
import { useAuth } from '../lib/auth'

const ROLE_COLOR = { admin: '#16a34a', manager: '#2563eb', employee: '#6b7280' }

function initials(name, email) {
  const src = name || email || '?'
  const parts = src.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

// ── Shared field components ────────────────────────────────────────────────────

function Field({ label, children }) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  )
}

function TextInput({ value, onChange, placeholder, readOnly, type = 'text', suffix }) {
  return (
    <div style={{ position: 'relative' }}>
      <input
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        readOnly={readOnly}
        style={{
          ...inputStyle,
          paddingRight: suffix ? 38 : 12,
          background: readOnly ? '#f9fafb' : '#fff',
          color: readOnly ? '#9ca3af' : '#111827',
          cursor: readOnly ? 'default' : 'text',
        }}
        onFocus={e => { if (!readOnly) e.target.style.borderColor = '#93c5fd' }}
        onBlur={e =>  { if (!readOnly) e.target.style.borderColor = '#e5e7eb' }}
      />
      {suffix && (
        <div style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', display: 'flex' }}>
          {suffix}
        </div>
      )}
    </div>
  )
}

// ── Toast ──────────────────────────────────────────────────────────────────────

function Toast({ message, type = 'success' }) {
  return (
    <div style={{
      position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
      display: 'flex', alignItems: 'center', gap: 8,
      padding: '10px 18px', borderRadius: 10,
      background: type === 'success' ? '#111827' : '#ef4444',
      color: '#fff', fontSize: 13, fontWeight: 500,
      fontFamily: 'Inter, sans-serif',
      boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
      zIndex: 2000,
      animation: 'fadeInUp 0.2s ease',
    }}>
      {type === 'success' && <Check size={14} />}
      {message}
    </div>
  )
}

// ── Modal shell ────────────────────────────────────────────────────────────────

function Modal({ title, onClose, children }) {
  // Close on Escape
  useEffect(() => {
    function handler(e) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{
        background: '#fff', borderRadius: 16, width: 420,
        padding: '24px 28px 28px',
        boxShadow: '0 20px 60px rgba(0,0,0,0.16)',
        fontFamily: 'Inter, sans-serif',
        animation: 'modalIn 0.18s ease',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#111827' }}>{title}</h2>
          <button onClick={onClose} style={smBtn}
            onMouseEnter={e => e.currentTarget.style.background = '#f3f4f6'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
            <X size={15} color="#6b7280" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ── Edit Profile modal ─────────────────────────────────────────────────────────

function EditProfileModal({ user, onClose, onToast }) {
  const { refreshUser } = useAuth()
  const [name,   setName]   = useState(user.name || '')
  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState('')

  async function handleSave(e) {
    e.preventDefault()
    setError('')
    if (name === (user.name || '')) { onClose(); return }

    setSaving(true)
    try {
      await api.patch('/auth/me', { name })
      refreshUser()
      onToast('Profile updated')
      onClose()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save changes')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Edit Profile" onClose={onClose}>
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

        <Field label="Email">
          <TextInput value={user.email} readOnly />
        </Field>

        <Field label="Role">
          <TextInput value={user.role} readOnly />
        </Field>

        <Field label="Full Name">
          <TextInput
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Your full name"
          />
        </Field>

        {error && <p style={{ margin: 0, fontSize: 12, color: '#ef4444' }}>{error}</p>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" onClick={onClose} style={cancelBtnStyle}>Cancel</button>
          <button type="submit" disabled={saving} style={{ ...saveBtnStyle, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ── Change Password modal ──────────────────────────────────────────────────────

function ChangePasswordModal({ onClose, onToast }) {
  const { refreshUser } = useAuth()
  const [curPwd,    setCurPwd]    = useState('')
  const [newPwd,    setNewPwd]    = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [showCur,   setShowCur]   = useState(false)
  const [showNew,   setShowNew]   = useState(false)
  const [showConf,  setShowConf]  = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState('')

  function toggleBtn(show, setShow) {
    return (
      <button type="button" onClick={() => setShow(v => !v)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af', display: 'flex', padding: 0 }}>
        {show ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    )
  }

  async function handleSave(e) {
    e.preventDefault()
    setError('')
    if (!curPwd)            { setError('Current password is required'); return }
    if (newPwd.length < 6)  { setError('New password must be at least 6 characters'); return }
    if (newPwd !== confirmPwd) { setError('New passwords do not match'); return }

    setSaving(true)
    try {
      await api.patch('/auth/me', { current_password: curPwd, new_password: newPwd })
      refreshUser()
      onToast('Password changed successfully')
      onClose()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to change password')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Change Password" onClose={onClose}>
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

        <Field label="Current Password">
          <TextInput
            type={showCur ? 'text' : 'password'}
            value={curPwd}
            onChange={e => setCurPwd(e.target.value)}
            placeholder="••••••••"
            suffix={toggleBtn(showCur, setShowCur)}
          />
        </Field>

        <Field label="New Password">
          <TextInput
            type={showNew ? 'text' : 'password'}
            value={newPwd}
            onChange={e => setNewPwd(e.target.value)}
            placeholder="••••••••  (min 6 characters)"
            suffix={toggleBtn(showNew, setShowNew)}
          />
        </Field>

        <Field label="Confirm New Password">
          <TextInput
            type={showConf ? 'text' : 'password'}
            value={confirmPwd}
            onChange={e => setConfirmPwd(e.target.value)}
            placeholder="••••••••"
            suffix={toggleBtn(showConf, setShowConf)}
          />
        </Field>

        {error && <p style={{ margin: 0, fontSize: 12, color: '#ef4444' }}>{error}</p>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" onClick={onClose} style={cancelBtnStyle}>Cancel</button>
          <button type="submit" disabled={saving} style={{ ...saveBtnStyle, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Saving…' : 'Change Password'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ── Dropdown section divider ───────────────────────────────────────────────────

function Section({ label, children }) {
  return (
    <div style={{ padding: '4px 6px' }}>
      {label && (
        <p style={{ margin: '2px 4px 4px', fontSize: 10, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.08em', fontFamily: 'Inter, sans-serif' }}>
          {label}
        </p>
      )}
      {children}
    </div>
  )
}

function MenuItem({ icon: Icon, label, onClick, danger }) {
  return (
    <button onClick={onClick}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 9,
        padding: '7px 10px', borderRadius: 8,
        background: 'transparent', border: 'none', cursor: 'pointer',
        fontSize: 13, fontWeight: 500,
        color: danger ? '#ef4444' : '#374151',
        fontFamily: 'Inter, sans-serif', textAlign: 'left',
        transition: 'background 0.1s',
      }}
      onMouseEnter={e => e.currentTarget.style.background = danger ? '#fef2f2' : '#f3f4f6'}
      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
      <Icon size={14} strokeWidth={2} />
      {label}
    </button>
  )
}

// ── UserProfileDropdown ────────────────────────────────────────────────────────

// variant 'sidebar': the signed-in admin block at the foot of the sidebar; the
// menu opens upward. Default: the avatar button.
export default function UserProfileDropdown({ variant = 'avatar' }) {
  const { user, logout } = useAuth()
  const navigate  = useNavigate()
  const dropRef   = useRef(null)

  const [open,       setOpen]       = useState(false)
  const [showEdit,   setShowEdit]   = useState(false)
  const [showPwd,    setShowPwd]    = useState(false)
  const [toast,      setToast]      = useState(null)  // { message, type }

  // Close dropdown on outside click
  useEffect(() => {
    function handler(e) {
      if (dropRef.current && !dropRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(t)
  }, [toast])

  if (!user) return null

  const color = ROLE_COLOR[user.role] || '#6b7280'
  const ini   = initials(user.name, user.email)

  function handleLogout() {
    setOpen(false)
    logout()
    navigate('/login')
  }

  function showToast(message, type = 'success') {
    setToast({ message, type })
  }

  return (
    <>
      {/* Inject keyframe animations once */}
      <style>{`
        @keyframes fadeInUp { from { opacity:0; transform:translateX(-50%) translateY(6px) } to { opacity:1; transform:translateX(-50%) translateY(0) } }
        @keyframes modalIn  { from { opacity:0; transform:scale(0.96) } to { opacity:1; transform:scale(1) } }
        @keyframes dropIn   { from { opacity:0; transform:translateY(-6px) } to { opacity:1; transform:translateY(0) } }
      `}</style>

      <div ref={dropRef} style={{ position: 'relative' }}>
        {variant === 'sidebar' ? (
          <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open}
            aria-label={`Account menu for ${user.name || user.email}`}
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '6px', border: 0, borderRadius: 8, background: open ? 'var(--ds-muted)' : 'transparent', cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'inherit' }}>
            <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 999, background: 'var(--ds-accent-soft)', color: 'var(--ds-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, flex: 'none' }}>{ini}</span>
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.25 }}>
              <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name || 'Workspace admin'}</span>
              <span style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.email}</span>
            </span>
          </button>
        ) : (
        <button
          onClick={() => setOpen(o => !o)}
          title={user.name || user.email}
          style={{
            width: 34, height: 34, borderRadius: '50%',
            background: open ? color + '33' : color + '22',
            border: '2px solid ' + (open ? color + '66' : 'transparent'),
            color, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 12, fontWeight: 700, fontFamily: 'Inter, sans-serif',
            transition: 'all 0.15s', flexShrink: 0,
          }}
          onMouseEnter={e => { e.currentTarget.style.background = color + '33'; e.currentTarget.style.borderColor = color + '55' }}
          onMouseLeave={e => { if (!open) { e.currentTarget.style.background = color + '22'; e.currentTarget.style.borderColor = 'transparent' } }}
        >
          {ini}
        </button>
        )}

        {/* ── Dropdown ── */}
        {open && (
          <div style={{
            position: 'absolute', ...(variant === 'sidebar' ? { bottom: 'calc(100% + 8px)', left: 0 } : { top: 'calc(100% + 10px)', right: 0 }),
            width: 240, background: '#ffffff',
            border: '1px solid #e5e7eb', borderRadius: 12,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            zIndex: 400, overflow: 'hidden',
            animation: 'dropIn 0.15s ease',
          }}>

            {/* ── Section 1: User info (non-clickable) ── */}
            <div style={{ padding: '16px', borderBottom: '1px solid #f3f4f6' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: '50%', flexShrink: 0,
                  background: color + '22', color,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 15, fontWeight: 700, fontFamily: 'Inter, sans-serif',
                }}>
                  {ini}
                </div>
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#111827', fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {user.name || '(no name set)'}
                  </p>
                  <p style={{ margin: '1px 0 4px', fontSize: 12, color: '#6b7280', fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {user.email}
                  </p>
                  <span style={{
                    fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 99,
                    background: color + '18', color,
                    textTransform: 'uppercase', letterSpacing: '0.06em',
                    fontFamily: 'Inter, sans-serif',
                  }}>
                    {user.role}
                  </span>
                </div>
              </div>
            </div>

            {/* ── Section 2: Account ── */}
            <div style={{ borderBottom: '1px solid #f3f4f6' }}>
              <Section label="Account">
                <MenuItem icon={User}     label="Edit Profile"    onClick={() => { setOpen(false); setShowEdit(true) }} />
                <MenuItem icon={KeyRound} label="Change Password" onClick={() => { setOpen(false); setShowPwd(true) }} />
              </Section>
            </div>

            {/* ── Section 3: Help ── */}
            <div style={{ borderBottom: '1px solid #f3f4f6' }}>
              <Section label="Help">
                <MenuItem icon={LifeBuoy} label="Support" onClick={() => { setOpen(false); window.open('https://hellm.io/contact', '_blank', 'noopener,noreferrer') }} />
              </Section>
            </div>

            {/* ── Section 4: Danger ── */}
            <Section>
              <MenuItem icon={LogOut} label="Sign Out" onClick={handleLogout} danger />
            </Section>

          </div>
        )}
      </div>

      {/* ── Modals ── */}
      {showEdit && (
        <EditProfileModal
          user={user}
          onClose={() => setShowEdit(false)}
          onToast={showToast}
        />
      )}
      {showPwd && (
        <ChangePasswordModal
          onClose={() => setShowPwd(false)}
          onToast={showToast}
        />
      )}

      {/* ── Toast ── */}
      {toast && <Toast message={toast.message} type={toast.type} />}
    </>
  )
}

// ── Shared styles ──────────────────────────────────────────────────────────────

const labelStyle = {
  display: 'block', fontSize: 11, fontWeight: 600, color: '#6b7280',
  textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 5,
  fontFamily: 'Inter, sans-serif',
}

const inputStyle = {
  width: '100%', padding: '8px 12px', borderRadius: 8,
  border: '1px solid #e5e7eb', background: '#fff',
  fontSize: 13, color: '#111827', outline: 'none',
  fontFamily: 'Inter, sans-serif', boxSizing: 'border-box',
  transition: 'border-color 0.15s',
}

const smBtn = {
  width: 28, height: 28, borderRadius: 6, border: 'none', background: 'transparent',
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
  transition: 'background 0.15s',
}

const cancelBtnStyle = {
  padding: '8px 18px', borderRadius: 8,
  border: '1px solid #e5e7eb', background: '#fff',
  fontSize: 13, fontWeight: 600, color: '#374151',
  cursor: 'pointer', fontFamily: 'Inter, sans-serif',
}

const saveBtnStyle = {
  padding: '8px 18px', borderRadius: 8,
  border: 'none', background: '#111827',
  fontSize: 13, fontWeight: 600, color: '#fff',
  cursor: 'pointer', fontFamily: 'Inter, sans-serif',
  transition: 'opacity 0.15s',
}
