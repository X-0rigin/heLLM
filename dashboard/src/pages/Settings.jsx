import { useState, useEffect, useRef, useCallback } from 'react'
import { Copy, Check, RefreshCw, Clock } from 'lucide-react'
import api from '../lib/api'
import Modal from '../components/Modal'

// ── Helpers ────────────────────────────────────────────────────────────────────

const INTERVALS = [
  { label: '30s',    value: 30 },
  { label: '1 min',  value: 60 },
  { label: '5 min',  value: 300 },
  { label: '10 min', value: 600 },
  { label: '30 min', value: 1800 },
]

function fmtLastSaved(date) {
  if (!date) return null
  const s = Math.floor((Date.now() - new Date(date).getTime()) / 1000)
  if (s < 10)   return 'Last saved just now'
  if (s < 60)   return `Last saved ${s}s ago`
  if (s < 3600) return `Last saved ${Math.floor(s / 60)} min ago`
  return `Last saved ${Math.floor(s / 3600)}h ago`
}

function genKey() {
  const arr = new Uint8Array(24)
  crypto.getRandomValues(arr)
  return 'hellm_ak_' + Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('')
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function SectionHeading({ children }) {
  return (
    <h3
      className="text-[11px] uppercase tracking-widest font-semibold pb-3 mb-5"
      style={{ color: 'var(--t3)', borderBottom: '1px solid var(--border)' }}
    >
      {children}
    </h3>
  )
}

function Field({ label, hint, children }) {
  return (
    <div>
      <label className="block text-[11px] uppercase tracking-widest font-medium mb-1.5"
             style={{ color: 'var(--t4)' }}>
        {label}
      </label>
      {hint && <p className="text-[11px] mb-2" style={{ color: 'var(--t5)' }}>{hint}</p>}
      {children}
    </div>
  )
}

function Toggle({ checked, onChange }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative flex-shrink-0 transition-colors duration-200"
      style={{
        width: 36, height: 20, borderRadius: 10, cursor: 'pointer', border: 'none',
        background: checked ? 'var(--accent)' : 'var(--border-input)',
        outline: 'none',
      }}
    >
      <span style={{
        position: 'absolute', top: 2,
        left: checked ? 18 : 2,
        width: 16, height: 16, borderRadius: '50%',
        background: '#fff', transition: 'left 0.2s ease',
        boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
      }} />
    </button>
  )
}

function SegmentedPills({ options, value, onChange }) {
  return (
    <div className="flex gap-1 p-1 rounded-lg"
         style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', width: 'fit-content' }}>
      {options.map(opt => (
        <button
          key={opt.value} type="button"
          onClick={() => onChange(opt.value)}
          className="px-3 py-1 rounded-md text-xs font-medium transition-all"
          style={value === opt.value
            ? { background: 'var(--accent)', color: 'var(--on-accent)' }
            : { background: 'transparent', color: 'var(--t3)' }
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function Toast({ message, type }) {
  return (
    <div
      className="fixed bottom-6 right-6 z-[9999] px-4 py-3 rounded-lg text-sm font-medium text-white animate-slide-up"
      style={{ background: type === 'success' ? '#10b981' : '#ef4444', boxShadow: '0 4px 20px rgba(0,0,0,0.25)', maxWidth: 360 }}
    >
      {message}
    </div>
  )
}

function ConfirmModal({ title, description, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel }) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="text-sm mb-5 leading-relaxed" style={{ color: 'var(--t3)' }}>{description}</p>
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel} className="modal-btn-cancel">Cancel</button>
        <button type="button" onClick={onConfirm}
          className="modal-btn-save"
          style={danger ? { background: '#ef4444', borderColor: '#ef4444' } : {}}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Settings() {
  // Form state
  const [orgName,              setOrgName]              = useState('')
  const [notifyEmail,          setNotifyEmail]          = useState('')
  const [syncInterval,         setSyncInterval]         = useState(60)
  const [notifyHardBlock,      setNotifyHardBlock]      = useState(true)
  const [notifyHardBlockEmail, setNotifyHardBlockEmail] = useState('')
  const [notifyWarn,           setNotifyWarn]           = useState(false)
  const [notifyWarnEmail,      setNotifyWarnEmail]      = useState('')
  const [notifySilent,         setNotifySilent]         = useState(false)
  const [notifySilentEmail,    setNotifySilentEmail]    = useState('')
  const [apiKey,               setApiKey]               = useState('')

  // UI state
  const [loaded,    setLoaded]    = useState(false)
  const [dirty,     setDirty]     = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [lastSaved, setLastSaved] = useState(null)
  const [copied,    setCopied]    = useState(false)
  const [toast,     setToast]     = useState(null)

  // Modals
  const [showRegenModal, setShowRegenModal] = useState(false)
  const [showClearModal, setShowClearModal] = useState(false)
  const [showResetModal, setShowResetModal] = useState(false)

  // Track original values for dirty detection
  const origRef = useRef(null)

  // ── Load settings on mount ──────────────────────────────────────────────────
  useEffect(() => {
    api.get('/settings').then(({ data }) => {
      const s = data.settings
      setOrgName(s.org_name             ?? '')
      setNotifyEmail(s.notification_email  ?? '')
      setSyncInterval(s.policy_sync_interval ?? 60)
      setNotifyHardBlock(s.notify_hard_block       ?? true)
      setNotifyHardBlockEmail(s.notify_hard_block_email ?? '')
      setNotifyWarn(s.notify_warn           ?? false)
      setNotifyWarnEmail(s.notify_warn_email    ?? '')
      setNotifySilent(s.notify_log          ?? false)
      setNotifySilentEmail(s.notify_log_email     ?? '')
      setApiKey(s.api_key ?? '')
      setLastSaved(s.updated_at ?? null)
      origRef.current = s
      setLoaded(true)
    }).catch(() => {
      showToast('Failed to load settings', 'error')
      setLoaded(true)
    })
  }, [])

  // ── Helpers ─────────────────────────────────────────────────────────────────
  function showToast(message, type = 'success') {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3500)
  }

  function mk(setter) {
    return (val) => { setter(val); setDirty(true) }
  }

  function handleNotifyEmailChange(val) {
    const orig = origRef.current
    if (!orig || notifyHardBlockEmail === notifyEmail) setNotifyHardBlockEmail(val)
    if (!orig || notifyWarnEmail      === notifyEmail) setNotifyWarnEmail(val)
    if (!orig || notifySilentEmail    === notifyEmail) setNotifySilentEmail(val)
    setNotifyEmail(val)
    setDirty(true)
  }

  function copyKey(key) {
    navigator.clipboard.writeText(key)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // ── Save ────────────────────────────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    setSaving(true)
    try {
      const { data } = await api.patch('/settings', {
        org_name:                orgName,
        notification_email:      notifyEmail,
        policy_sync_interval:    syncInterval,
        notify_hard_block:       notifyHardBlock,
        notify_hard_block_email: notifyHardBlockEmail,
        notify_warn:             notifyWarn,
        notify_warn_email:       notifyWarnEmail,
        notify_log:              notifySilent,
        notify_log_email:        notifySilentEmail,
        api_key:                 apiKey,
      })
      origRef.current = data.settings
      setLastSaved(data.settings.updated_at)
      setDirty(false)
      showToast('Settings saved successfully')
    } catch {
      showToast('Failed to save settings', 'error')
    } finally {
      setSaving(false)
    }
  }, [orgName, notifyEmail, syncInterval, notifyHardBlock, notifyHardBlockEmail,
      notifyWarn, notifyWarnEmail, notifySilent, notifySilentEmail, apiKey])

  // ── Regenerate API key ───────────────────────────────────────────────────────
  async function handleRegen() {
    setShowRegenModal(false)
    const newKey = genKey()
    try {
      const { data } = await api.patch('/settings', { api_key: newKey })
      setApiKey(data.settings.api_key)
      setLastSaved(data.settings.updated_at)
      origRef.current = { ...origRef.current, api_key: data.settings.api_key }
      navigator.clipboard.writeText(data.settings.api_key)
      showToast('New key generated and copied to clipboard!')
    } catch {
      showToast('Failed to regenerate key', 'error')
    }
  }

  // ── Danger zone ─────────────────────────────────────────────────────────────
  async function handleClearViolations() {
    setShowClearModal(false)
    try {
      await api.delete('/violations/bulk')
      showToast('All violations cleared')
    } catch {
      showToast('Failed to clear violations', 'error')
    }
  }

  async function handleResetRules() {
    setShowResetModal(false)
    showToast('Rule reset is not yet implemented', 'error')
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  const notifyRows = [
    {
      key: 'hardBlock', label: 'Hard Block violations',
      badge: { bg: 'rgba(239,68,68,0.1)', color: '#ef4444' },
      checked: notifyHardBlock, onToggle: mk(setNotifyHardBlock),
      email: notifyHardBlockEmail, onEmail: mk(setNotifyHardBlockEmail),
    },
    {
      key: 'warn', label: 'Warn violations',
      badge: { bg: 'rgba(245,158,11,0.1)', color: '#f59e0b' },
      checked: notifyWarn, onToggle: mk(setNotifyWarn),
      email: notifyWarnEmail, onEmail: mk(setNotifyWarnEmail),
    },
    {
      key: 'silent', label: 'Silent Log violations',
      badge: { bg: 'rgba(59,130,246,0.1)', color: '#3b82f6' },
      checked: notifySilent, onToggle: mk(setNotifySilent),
      email: notifySilentEmail, onEmail: mk(setNotifySilentEmail),
    },
  ]

  const lastSavedLabel = fmtLastSaved(lastSaved)

  if (!loaded) {
    return (
      <div className="p-6 flex items-center justify-center" style={{ minHeight: 300 }}>
        <div className="btn-spinner" style={{ width: 20, height: 20, border: '2px solid var(--border)', borderTopColor: 'var(--accent)' }} />
      </div>
    )
  }

  return (
    <div className="p-6 pb-0 animate-fade-in flex flex-col">

      {/* Page header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>Settings</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>Organisation configuration</p>
        </div>
        {lastSavedLabel && (
          <div className="flex items-center gap-1.5 text-xs" style={{ color: '#94a3b8' }}>
            <Clock size={12} />
            {lastSavedLabel}
          </div>
        )}
      </div>

      {/* Two-column grid */}
      <div className="grid gap-6 mb-6" style={{ gridTemplateColumns: '3fr 2fr', alignItems: 'start' }}>

        {/* ── Left column ── */}
        <div className="space-y-6">

          {/* Organisation */}
          <div className="card p-6">
            <SectionHeading>Organisation</SectionHeading>
            <div className="space-y-5">
              <Field label="Organisation Name">
                <input
                  value={orgName}
                  onChange={e => { setOrgName(e.target.value); setDirty(true) }}
                  className="field-input"
                />
              </Field>
              <Field label="Notification Email" hint="Default email for violation alerts.">
                <input
                  type="email" value={notifyEmail}
                  onChange={e => handleNotifyEmailChange(e.target.value)}
                  className="field-input"
                />
              </Field>
            </div>
          </div>

          {/* Notifications */}
          <div className="card p-6">
            <SectionHeading>Notifications</SectionHeading>
            <p className="text-xs mb-4" style={{ color: 'var(--t4)' }}>
              Choose which violation types trigger email alerts and where to send them.
            </p>
            <div className="space-y-0">
              {notifyRows.map(({ key, label, badge, checked, onToggle, email, onEmail }, i) => (
                <div
                  key={key}
                  className="py-3.5"
                  style={i < notifyRows.length - 1 ? { borderBottom: '1px solid var(--border)' } : {}}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                        style={{ background: badge.bg, color: badge.color }}>
                        {key === 'hardBlock' ? 'BLOCK' : key === 'warn' ? 'WARN' : 'LOG'}
                      </span>
                      <span className="text-sm" style={{ color: 'var(--t2)' }}>{label}</span>
                    </div>
                    <Toggle checked={checked} onChange={onToggle} />
                  </div>
                  {checked && (
                    <input
                      type="email" value={email}
                      onChange={e => onEmail(e.target.value)}
                      placeholder="email@company.com"
                      className="field-input mt-2.5"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Right column ── */}
        <div className="space-y-6">

          {/* Extension API Key */}
          <div className="card p-6">
            <SectionHeading>Extension API Key</SectionHeading>
            <p className="text-xs mb-4" style={{ color: 'var(--t3)' }}>
              Paste this token into the heLLM extension to enable authenticated policy sync.
            </p>
            <div
              className="rounded-lg px-3 py-2.5 font-mono text-xs truncate mb-3"
              style={{ background: 'var(--bg-code)', border: '1px solid var(--border)', color: 'var(--accent)' }}
            >
              {apiKey || '—'}
            </div>
            <div className="flex gap-2">
              <button
                type="button" onClick={() => copyKey(apiKey)}
                disabled={!apiKey}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all disabled:opacity-40"
                style={{ border: '1px solid var(--border-input)', color: 'var(--t3)' }}
                onMouseEnter={e => { e.currentTarget.style.color = 'var(--accent)'; e.currentTarget.style.borderColor = 'var(--accent-border)' }}
                onMouseLeave={e => { e.currentTarget.style.color = 'var(--t3)';     e.currentTarget.style.borderColor = 'var(--border-input)' }}
              >
                {copied ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                {copied ? 'Copied!' : 'Copy Key'}
              </button>
              <button
                type="button" onClick={() => setShowRegenModal(true)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-all"
                style={{ border: '1px solid var(--border-input)', color: 'var(--t3)' }}
                onMouseEnter={e => { e.currentTarget.style.color = '#ef4444'; e.currentTarget.style.borderColor = 'rgba(239,68,68,0.4)' }}
                onMouseLeave={e => { e.currentTarget.style.color = 'var(--t3)'; e.currentTarget.style.borderColor = 'var(--border-input)' }}
              >
                <RefreshCw size={13} /> Regenerate
              </button>
            </div>
          </div>

          {/* Policy Sync Interval */}
          <div className="card p-6">
            <SectionHeading>Policy Sync Interval</SectionHeading>
            <p className="text-xs mb-4" style={{ color: 'var(--t4)' }}>
              How often the extension re-fetches the rule set from the server.
            </p>
            <SegmentedPills
              options={INTERVALS}
              value={syncInterval}
              onChange={v => { setSyncInterval(v); setDirty(true) }}
            />
            <p className="text-[11px] mt-3" style={{ color: 'var(--t5)' }}>
              Current: every {INTERVALS.find(o => o.value === syncInterval)?.label ?? `${syncInterval}s`}
            </p>
          </div>

        </div>
      </div>

      {/* Danger Zone — full width */}
      <div
        className="mb-6 rounded-xl p-6"
        style={{
          border: '1px solid rgba(239,68,68,0.25)',
          borderLeftWidth: 4,
          borderLeftColor: '#ef4444',
          background: 'rgba(239,68,68,0.04)',
        }}
      >
        <h3 className="text-[11px] uppercase tracking-widest font-semibold mb-1" style={{ color: '#ef4444' }}>
          Danger Zone
        </h3>
        <p className="text-[11px] mb-5" style={{ color: 'var(--t5)' }}>
          These actions are irreversible. Please proceed with caution.
        </p>
        <div className="grid grid-cols-2 gap-4">
          {[
            {
              title:   'Clear All Violations',
              desc:    'Permanently deletes all violation records. Charts and stats will reset to zero.',
              label:   'Clear All',
              onClick: () => setShowClearModal(true),
            },
            {
              title:   'Reset All Rules to Default',
              desc:    'Removes all custom rules and restores factory defaults. Active policies stop enforcing immediately.',
              label:   'Reset Rules',
              onClick: () => setShowResetModal(true),
            },
          ].map(item => (
            <div
              key={item.title}
              className="rounded-lg p-4 flex flex-col gap-3"
              style={{ background: 'var(--bg-card)', border: '1px solid rgba(239,68,68,0.15)' }}
            >
              <div>
                <p className="text-sm font-semibold mb-1" style={{ color: 'var(--t1)' }}>{item.title}</p>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--t5)' }}>{item.desc}</p>
              </div>
              <button
                type="button" onClick={item.onClick}
                className="self-start px-4 py-1.5 rounded-lg text-sm font-medium transition-all"
                style={{ border: '1px solid #ef4444', color: '#ef4444', background: 'transparent' }}
                onMouseEnter={e => { e.currentTarget.style.background = '#ef4444'; e.currentTarget.style.color = '#fff' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#ef4444' }}
              >
                {item.label}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Sticky footer */}
      <div
        className="sticky bottom-0 -mx-6 px-6 py-3 z-20 transition-all"
        style={{
          borderTop: `1px solid ${dirty ? 'rgba(59,130,246,0.3)' : 'var(--border)'}`,
          background: dirty ? 'color-mix(in srgb, var(--bg) 97%, #3b82f6 3%)' : 'var(--bg)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs" style={{ color: '#f59e0b', opacity: dirty ? 1 : 0, transition: 'opacity 0.2s' }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#f59e0b', display: 'inline-block' }} />
            Unsaved changes
          </div>
          <button
            type="button" onClick={handleSave}
            disabled={saving}
            className="px-5 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-2 disabled:opacity-70"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
            onMouseEnter={e => { if (!saving) e.currentTarget.style.background = 'var(--accent-hover)' }}
            onMouseLeave={e => e.currentTarget.style.background = 'var(--accent)'}
          >
            {saving && (
              <svg className="animate-spin" width={13} height={13} viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3"
                  strokeLinecap="round" strokeDasharray="42" strokeDashoffset="14" />
              </svg>
            )}
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>

      {/* Modals */}
      {showRegenModal && (
        <ConfirmModal
          title="Regenerate API Key"
          description="This will invalidate the current key. The Chrome extension will stop working until it is updated with the new key. Continue?"
          confirmLabel="Yes, Regenerate" danger
          onConfirm={handleRegen}
          onCancel={() => setShowRegenModal(false)}
        />
      )}
      {showClearModal && (
        <ConfirmModal
          title="Clear All Violations"
          description="This will permanently delete all violation records. Charts and stats will reset to zero. This action cannot be undone."
          confirmLabel="Clear All Violations" danger
          onConfirm={handleClearViolations}
          onCancel={() => setShowClearModal(false)}
        />
      )}
      {showResetModal && (
        <ConfirmModal
          title="Reset All Rules to Default"
          description="This will remove all custom rules and restore factory defaults. Active policies will stop enforcing immediately. This action cannot be undone."
          confirmLabel="Reset Rules" danger
          onConfirm={handleResetRules}
          onCancel={() => setShowResetModal(false)}
        />
      )}

      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}
