import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, X, Check, CheckCheck } from 'lucide-react'
import api from '../lib/api'
import { SeverityDot, getFriendlyKeyword, relativeTime, llmFromUrl } from '../lib/violationUtils'

const STORAGE_KEY = 'hellm_notif_read_ids'

function getReadIds() {
  try { return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')) } catch { return new Set() }
}
function saveReadIds(set) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]))
}

export default function NotificationsPanel() {
  const navigate    = useNavigate()
  const [open,      setOpen]       = useState(false)
  const [violations, setViolations] = useState([])
  const [readIds,   setReadIds]    = useState(getReadIds)
  const [loading,   setLoading]    = useState(false)
  const panelRef    = useRef(null)

  // Load violations
  useEffect(() => {
    if (!open) return
    setLoading(true)
    api.get('/violations?limit=40&sort=created_at&dir=desc')
      .then(({ data }) => setViolations(data.violations || data || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [open])

  // Close on outside click
  useEffect(() => {
    function handler(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const unreadCount = violations.filter(v => !readIds.has(v.id)).length

  function markRead(id) {
    setReadIds(prev => { const next = new Set(prev); next.add(id); saveReadIds(next); return next })
  }

  function markAllRead() {
    const next = new Set(violations.map(v => v.id))
    saveReadIds(next)
    setReadIds(next)
  }

  return (
    <div ref={panelRef} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{ ...iconBtnStyle, background: open ? '#f3f4f6' : 'transparent', position: 'relative' }}
        onMouseEnter={e => e.currentTarget.style.background = '#f3f4f6'}
        onMouseLeave={e => e.currentTarget.style.background = open ? '#f3f4f6' : 'transparent'}
      >
        <Bell size={16} strokeWidth={2} color="#374151" />
        {unreadCount > 0 && (
          <span style={{
            position: 'absolute', top: 4, right: 4,
            width: 15, height: 15, borderRadius: '50%',
            background: '#ef4444', border: '2px solid #fff',
            fontSize: 8, fontWeight: 700, color: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: 'Inter, sans-serif',
          }}>
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div style={panelStyle}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 10px', borderBottom: '1px solid #f0f0f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Bell size={14} color="#374151" strokeWidth={2} />
              <span style={{ fontSize: 13, fontWeight: 700, color: '#111827', fontFamily: 'Inter, sans-serif' }}>Notifications</span>
              {unreadCount > 0 && (
                <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 99, background: '#fef2f2', color: '#ef4444' }}>
                  {unreadCount} new
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {unreadCount > 0 && (
                <button onClick={markAllRead} title="Mark all read"
                  style={{ ...smallBtnStyle, color: '#6b7280' }}
                  onMouseEnter={e => e.currentTarget.style.background = '#f3f4f6'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <CheckCheck size={14} />
                </button>
              )}
              <button onClick={() => setOpen(false)}
                style={smallBtnStyle}
                onMouseEnter={e => e.currentTarget.style.background = '#f3f4f6'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <X size={14} color="#6b7280" />
              </button>
            </div>
          </div>

          {/* List */}
          <div style={{ maxHeight: 360, overflowY: 'auto' }}>
            {loading ? (
              <p style={{ padding: '20px 16px', fontSize: 12, color: '#9ca3af', textAlign: 'center', fontFamily: 'Inter, sans-serif' }}>Loading…</p>
            ) : violations.length === 0 ? (
              <p style={{ padding: '20px 16px', fontSize: 12, color: '#9ca3af', textAlign: 'center', fontFamily: 'Inter, sans-serif' }}>No violations yet</p>
            ) : violations.map(v => {
              const isRead = readIds.has(v.id)
              const llm    = llmFromUrl(v.url || '')
              return (
                <div key={v.id}
                  onClick={() => { markRead(v.id); navigate('/violations'); setOpen(false) }}
                  style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 16px',
                    cursor: 'pointer', borderBottom: '1px solid #f9fafb',
                    background: isRead ? 'transparent' : 'rgba(37,99,235,0.03)',
                    transition: 'background 0.1s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = '#f9fafb'}
                  onMouseLeave={e => e.currentTarget.style.background = isRead ? 'transparent' : 'rgba(37,99,235,0.03)'}
                >
                  <div style={{ marginTop: 3 }}>
                    <SeverityDot action={v.action} size={7} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#111827', fontFamily: 'monospace' }}>
                        {getFriendlyKeyword(v.keyword)}
                      </span>
                      {llm && <span style={{ fontSize: 11, color: '#6b7280', fontFamily: 'Inter, sans-serif' }}>{llm}</span>}
                      {!isRead && (
                        <span style={{ marginLeft: 'auto', width: 6, height: 6, borderRadius: '50%', background: '#2563eb', flexShrink: 0 }} />
                      )}
                    </div>
                    <p style={{ fontSize: 11, color: '#6b7280', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'Inter, sans-serif' }}>
                      {v.user_email || v.user_name || 'Anonymous'} · {relativeTime(v.created_at)}
                    </p>
                  </div>
                  {!isRead && (
                    <button
                      onClick={e => { e.stopPropagation(); markRead(v.id) }}
                      title="Mark read"
                      style={{ ...smallBtnStyle, marginTop: 1 }}
                      onMouseEnter={e => { e.stopPropagation(); e.currentTarget.style.background = '#f3f4f6' }}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <Check size={12} color="#9ca3af" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          {/* Footer */}
          <div style={{ padding: '10px 16px', borderTop: '1px solid #f0f0f0' }}>
            <button
              onClick={() => { setOpen(false); navigate('/notifications') }}
              style={{
                width: '100%', padding: '7px', borderRadius: 8,
                background: '#f9fafb', border: '1px solid #e5e7eb',
                fontSize: 12, fontWeight: 600, color: '#374151',
                cursor: 'pointer', fontFamily: 'Inter, sans-serif',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#f3f4f6'}
              onMouseLeave={e => e.currentTarget.style.background = '#f9fafb'}>
              View all notifications
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const iconBtnStyle = {
  width: 36, height: 36, borderRadius: '50%',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', border: 'none', cursor: 'pointer', transition: 'background 0.15s',
}

const smallBtnStyle = {
  width: 24, height: 24, borderRadius: 6,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'transparent', border: 'none', cursor: 'pointer', transition: 'background 0.15s',
}

const panelStyle = {
  position: 'absolute', top: 'calc(100% + 8px)', right: 0,
  width: 360, background: '#ffffff',
  border: '1px solid #e5e7eb', borderRadius: 14,
  boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
  zIndex: 300,
}
