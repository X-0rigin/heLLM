import { useState, useEffect, useRef } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import api from '../lib/api'
import Modal from '../components/Modal'

const LOGO_COLORS = {
  claude:     '#d97706',
  chatgpt:    '#10b981',
  gemini:     '#4285f4',
  copilot:    '#0078d4',
  deepseek:   '#6366f1',
  perplexity: '#00e5ff',
}

const LOGO_LABELS = {
  claude: 'CL', chatgpt: 'AI', gemini: 'GM',
  copilot: 'CP', deepseek: 'DS', perplexity: 'PX',
}

const PRESET_COLORS = [
  '#00e5ff', '#00ff88', '#6366f1', '#f59e0b',
  '#ef4444', '#10b981', '#f97316', '#8b5cf6',
  '#ec4899', '#0ea5e9', '#84cc16', '#64748b',
]

// Returns true if the favicon URL resolves to a real (non-blank) image.
// Google's favicon API returns a 1×1 placeholder for unknown domains.
function isValidFavicon(url) {
  return new Promise(resolve => {
    const img = new Image()
    img.onload  = () => resolve(img.naturalWidth > 1)
    img.onerror = () => resolve(false)
    img.src = url
  })
}

function faviconUrl(domain) {
  return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`
}

// ── Generic pill toggle ───────────────────────────────────────────────────────

const SEGMENTS = [
  { value: 'allowed', label: 'Allowed', color: '#84cc16', bg: 'rgba(132,204,22,0.18)', border: 'rgba(132,204,22,0.35)' },
  { value: 'warn',    label: 'Warn',    color: '#f59e0b', bg: 'rgba(245,158,11,0.18)', border: 'rgba(245,158,11,0.35)' },
  { value: 'blocked', label: 'Blocked', color: '#ef4444', bg: 'rgba(239,68,68,0.18)',  border: 'rgba(239,68,68,0.35)'  },
]

const BLOCK_SEGMENTS = [
  { value: 'hard_block', label: 'Hard Block', color: '#ef4444', bg: 'rgba(239,68,68,0.18)',  border: 'rgba(239,68,68,0.35)'  },
  { value: 'redirect',   label: 'Redirect',   color: '#3b82f6', bg: 'rgba(59,130,246,0.18)', border: 'rgba(59,130,246,0.35)' },
]

function PillToggle({ segments, value, saving, onChange }) {
  const idx    = segments.findIndex(s => s.value === value)
  const active = segments[Math.max(0, idx)]
  const n      = segments.length

  return (
    <div
      className="relative flex rounded-full"
      style={{
        background: 'var(--bg-input)',
        border:     '1px solid var(--border-input)',
        padding:    '3px',
        overflow:   'hidden',
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position:      'absolute',
          top:           '3px',
          bottom:        '3px',
          left:          '3px',
          width:         `calc((100% - 6px) / ${n})`,
          borderRadius:  '9999px',
          background:    active.bg,
          border:        `1px solid ${active.border}`,
          transform:     `translateX(calc(100% * ${Math.max(0, idx)}))`,
          transition:    'transform 0.2s ease, background 0.2s ease, border-color 0.2s ease',
          pointerEvents: 'none',
        }}
      />
      {segments.map(seg => {
        const isActive = value === seg.value
        return (
          <button
            key={seg.value}
            type="button"
            disabled={saving}
            onClick={() => !isActive && onChange(seg.value)}
            className="relative flex-1 py-1.5 text-[11px] rounded-full z-10 disabled:cursor-not-allowed"
            style={{
              color:      isActive ? seg.color : 'var(--t4)',
              fontWeight: isActive ? 600 : 400,
              transition: 'color 0.2s ease',
            }}
          >
            {seg.label}
          </button>
        )
      })}
    </div>
  )
}

// ── LLM Avatar ────────────────────────────────────────────────────────────────

function LLMAvatar({ llm, color, initials, size = 'md' }) {
  const [faviconFailed, setFaviconFailed] = useState(false)
  const containerSize = size === 'sm' ? '40px' : '48px'
  const imgSize       = size === 'sm' ? '24px' : '32px'
  const fontSize      = size === 'sm' ? '12px' : '13px'

  return (
    <div
      style={{
        width:          containerSize,
        height:         containerSize,
        borderRadius:   '12px',
        flexShrink:     0,
        display:        'flex',
        alignItems:     'center',
        justifyContent: 'center',
        background:     'rgba(255,255,255,0.92)',
        border:         '1px solid var(--border)',
        color,
        fontFamily:     'monospace',
        fontWeight:     700,
        fontSize,
      }}
    >
      {llm.favicon_url && !faviconFailed ? (
        <img
          src={llm.favicon_url}
          alt={llm.name}
          style={{ width: imgSize, height: imgSize, objectFit: 'contain', borderRadius: '3px' }}
          onError={() => setFaviconFailed(true)}
        />
      ) : (
        initials
      )}
    </div>
  )
}

// ── Add LLM Modal ─────────────────────────────────────────────────────────────

function AddLLMModal({ onClose, onSaved }) {
  const [name,       setName]       = useState('')
  const [domain,     setDomain]     = useState('')
  const [status,     setStatus]     = useState('allowed')
  const [color,      setColor]      = useState(PRESET_COLORS[0])
  const [faviconSrc, setFaviconSrc] = useState('')
  const [saving,     setSaving]     = useState(false)
  const [error,      setError]      = useState('')
  const debounceRef = useRef(null)

  // 500ms debounce — fetch favicon as user types the domain
  useEffect(() => {
    clearTimeout(debounceRef.current)
    const clean = domain.trim().replace(/^https?:\/\//, '')
    if (!clean) { setFaviconSrc(''); return }
    debounceRef.current = setTimeout(async () => {
      const url   = faviconUrl(clean)
      const valid = await isValidFavicon(url)
      setFaviconSrc(valid ? url : '')
    }, 500)
    return () => clearTimeout(debounceRef.current)
  }, [domain])

  async function handleSave(e) {
    e.preventDefault()
    if (!name.trim() || !domain.trim()) return setError('Name and domain are required.')
    setSaving(true)
    setError('')
    try {
      const { data } = await api.post('/llms', {
        name:        name.trim(),
        domain:      domain.trim().replace(/^https?:\/\//, ''),
        status,
        color,
        favicon_url: faviconSrc || null,
      })
      onSaved(data.llm)
      onClose()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add LLM.')
    } finally {
      setSaving(false)
    }
  }

  const previewLlm      = { favicon_url: faviconSrc }
  const previewInitials = name ? name.slice(0, 2).toUpperCase() : 'LM'
  const cleanDomain     = domain.replace(/^https?:\/\//, '') || 'domain.com'

  return (
    <Modal title="Add LLM" onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-5">
        {error && <p className="text-danger text-xs">{error}</p>}

        {/* Name */}
        <div>
          <label className="field-label">LLM Name</label>
          <input
            value={name} onChange={e => setName(e.target.value)}
            className="field-input" placeholder="e.g. Mistral"
          />
        </div>

        {/* Domain */}
        <div>
          <label className="field-label">URL / Domain</label>
          <input
            value={domain} onChange={e => setDomain(e.target.value)}
            className="field-input" placeholder="e.g. mistral.ai"
          />
          <p className="text-[11px] mt-1.5" style={{ color: 'var(--t5)' }}>
            Favicon will be fetched automatically from this domain.
          </p>
        </div>

        {/* Color picker */}
        <div>
          <label className="field-label">Card Colour</label>
          <div className="flex flex-wrap gap-2 mt-1">
            {PRESET_COLORS.map(c => (
              <button
                key={c} type="button"
                onClick={() => setColor(c)}
                className="w-7 h-7 rounded-lg transition-all"
                style={{
                  background:    c,
                  outline:       color === c ? `2px solid ${c}` : 'none',
                  outlineOffset: '2px',
                  opacity:       color === c ? 1 : 0.5,
                }}
              />
            ))}
          </div>

          {/* Live preview */}
          <div
            className="flex items-center gap-3 mt-3 p-3 rounded-lg"
            style={{ background: 'var(--bg-input)', border: '1px solid var(--border)' }}
          >
            <LLMAvatar llm={previewLlm} color={color} initials={previewInitials} size="sm" />
            <div className="min-w-0">
              <p className="text-xs font-semibold" style={{ color: 'var(--t1)' }}>{name || 'LLM Name'}</p>
              <p className="text-[11px] font-mono" style={{ color: 'var(--t4)' }}>{cleanDomain}</p>
            </div>
            {faviconSrc && (
              <span className="ml-auto text-[10px] font-mono shrink-0" style={{ color: 'var(--t4)' }}>
                favicon found
              </span>
            )}
          </div>
        </div>

        {/* Status */}
        <div>
          <label className="field-label">Default Access</label>
          <PillToggle segments={SEGMENTS} value={status} saving={false} onChange={setStatus} />
        </div>

        {/* Buttons */}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose}
            className="flex-1 py-2 rounded-lg text-sm transition-all"
            style={{ border: '1px solid var(--border-input)', color: 'var(--t3)' }}>
            Cancel
          </button>
          <button type="submit" disabled={saving}
            className="flex-1 py-2 rounded-lg font-semibold text-sm transition-all disabled:opacity-50 glow-accent"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
            {saving ? 'Saving…' : 'Add LLM'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ── Delete Confirm Modal ──────────────────────────────────────────────────────

function DeleteModal({ llm, onClose, onDeleted }) {
  const [deleting, setDeleting] = useState(false)

  async function confirm() {
    setDeleting(true)
    try {
      await api.delete(`/llms/${llm.id}`)
      onDeleted(llm.id)
      onClose()
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Modal title="Remove LLM" onClose={onClose}>
      <p className="text-sm mb-5" style={{ color: 'var(--t2)' }}>
        Remove{' '}
        <span className="font-semibold" style={{ color: 'var(--t1)' }}>{llm.name}</span>
        {' '}from the policy? This cannot be undone.
      </p>
      <div className="flex gap-2">
        <button onClick={onClose} className="modal-btn-cancel">Cancel</button>
        <button onClick={confirm} disabled={deleting}
          className="modal-btn-save"
          style={{ background: deleting ? '#ef4444' : '#dc2626' }}>
          {deleting ? <><span className="btn-spinner" /> Removing…</> : 'Remove'}
        </button>
      </div>
    </Modal>
  )
}

// ── LLM Card ──────────────────────────────────────────────────────────────────

function LLMCard({ llm, onUpdate, onDelete }) {
  const [saving,      setSaving]      = useState(false)
  const [redirectUrl, setRedirectUrl] = useState(llm.redirect_to || '')
  const redirectRef = useRef(null)
  const color    = llm.color || LOGO_COLORS[llm.logo_key] || '#64748b'
  const initials = LOGO_LABELS[llm.logo_key] || llm.name.slice(0, 2).toUpperCase()

  async function handleStatusChange(next) {
    setSaving(true)
    try {
      const { data } = await api.patch(`/llms/${llm.id}`, { status: next })
      onUpdate(data.llm)
    } finally { setSaving(false) }
  }

  async function setActionOnBlock(val) {
    setSaving(true)
    try {
      const patch = { action_on_block: val }
      if (val === 'hard_block') {
        patch.redirect_to = null
        setRedirectUrl('')
      }
      const { data } = await api.patch(`/llms/${llm.id}`, patch)
      onUpdate(data.llm)
    } finally { setSaving(false) }
  }

  function handleRedirectChange(e) {
    const val = e.target.value
    setRedirectUrl(val)
    clearTimeout(redirectRef.current)
    redirectRef.current = setTimeout(async () => {
      try {
        const { data } = await api.patch(`/llms/${llm.id}`, { redirect_to: val || null })
        onUpdate(data.llm)
      } catch {}
    }, 600)
  }

  return (
    <div className="card card-hover p-5 flex flex-col gap-4 animate-fade-in relative h-full">
      {/* Delete button — always visible */}
      <button
        onClick={() => onDelete(llm)}
        className="absolute top-3 right-3 p-1.5 rounded-md transition-colors"
        style={{ color: '#6b7280' }}
        onMouseEnter={e => { e.currentTarget.style.color = '#dc2626'; e.currentTarget.style.background = '#fef2f2' }}
        onMouseLeave={e => { e.currentTarget.style.color = '#6b7280'; e.currentTarget.style.background = '' }}
        title="Remove LLM"
      >
        <Trash2 size={13} />
      </button>

      {/* Header */}
      <div className="flex items-center gap-3">
        <LLMAvatar llm={llm} color={color} initials={initials} />
        <div className="min-w-0">
          <p className="font-semibold text-sm" style={{ color: 'var(--t1)' }}>{llm.name}</p>
          <p className="text-[11px] font-mono truncate" style={{ color: 'var(--t4)' }}>{llm.domain}</p>
        </div>
      </div>

      {/* Status toggle */}
      <PillToggle segments={SEGMENTS} value={llm.status} saving={saving} onChange={handleStatusChange} />

      {/* Action on block */}
      {llm.status === 'blocked' && (
        <div className="flex flex-col gap-2">
          <p className="text-[10px] uppercase tracking-widest" style={{ color: 'var(--t4)' }}>
            Action on block
          </p>
          <PillToggle segments={BLOCK_SEGMENTS} value={llm.action_on_block} saving={saving} onChange={setActionOnBlock} />

          {llm.action_on_block === 'redirect' && (
            <div className="mt-1">
              <input
                type="url"
                value={redirectUrl}
                onChange={handleRedirectChange}
                placeholder="e.g. https://approved-llm.company.com"
                className="field-input text-xs"
              />
              <p className="text-[11px] mt-1.5" style={{ color: 'var(--t5)' }}>
                Users will be redirected here when they try to access this LLM.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function LLMs() {
  const [llms,      setLlms]      = useState([])
  const [loading,   setLoading]   = useState(true)
  const [showAdd,   setShowAdd]   = useState(false)
  const [delTarget, setDelTarget] = useState(null)

  useEffect(() => {
    api.get('/llms')
      .then(r => {
        const loaded = r.data.llms
        setLlms(loaded)

        // Retroactively fetch favicons for any LLM that doesn't have one yet
        loaded.filter(l => !l.favicon_url && l.domain).forEach(llm => {
          const url = faviconUrl(llm.domain)
          isValidFavicon(url).then(valid => {
            if (!valid) return
            api.patch(`/llms/${llm.id}`, { favicon_url: url })
              .then(r => setLlms(prev => prev.map(l => l.id === r.data.llm.id ? r.data.llm : l)))
              .catch(() => {})
          })
        })
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  function handleUpdate(updated) {
    setLlms(prev => prev.map(l => l.id === updated.id ? updated : l))
  }

  function handleAdded(llm) {
    setLlms(prev => [...prev, llm])
  }

  function handleDeleted(id) {
    setLlms(prev => prev.filter(l => l.id !== id))
  }

  return (
    <div className="p-6 animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-semibold" style={{ color: 'var(--t1)' }}>LLM Control</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--t3)' }}>Manage access to AI platforms</p>
        </div>
        <button onClick={() => setShowAdd(true)} className="btn btn-primary">
          <Plus size={14} />
          Add LLM
        </button>
      </div>

      {loading ? (
        <div className="text-sm font-mono animate-pulse" style={{ color: 'var(--t5)' }}>Loading…</div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          {llms.map(llm => (
            <LLMCard
              key={llm.id}
              llm={llm}
              onUpdate={handleUpdate}
              onDelete={setDelTarget}
            />
          ))}
        </div>
      )}

      {showAdd   && <AddLLMModal onClose={() => setShowAdd(false)} onSaved={handleAdded} />}
      {delTarget && <DeleteModal llm={delTarget} onClose={() => setDelTarget(null)} onDeleted={handleDeleted} />}
    </div>
  )
}
