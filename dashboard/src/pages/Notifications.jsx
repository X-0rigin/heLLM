import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Check, CheckCheck } from 'lucide-react'
import api from '../lib/api'
import { SeverityDot, getFriendlyKeyword, relativeTime, llmFromUrl, LLMIcon, TypeBadge } from '../lib/violationUtils'

const STORAGE_KEY = 'hellm_notif_read_ids'

function getReadIds() {
  try { return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')) } catch { return new Set() }
}
function saveReadIds(set) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]))
}

export default function Notifications() {
  const navigate = useNavigate()
  const [violations, setViolations] = useState([])
  const [readIds,    setReadIds]    = useState(getReadIds)
  const [loading,    setLoading]    = useState(true)
  const [filter,     setFilter]     = useState('all') // all | unread

  useEffect(() => {
    api.get('/violations?limit=100&sort=created_at&dir=desc')
      .then(({ data }) => setViolations(data.violations || data || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  function markRead(id) {
    setReadIds(prev => { const next = new Set(prev); next.add(id); saveReadIds(next); return next })
  }

  function markAllRead() {
    const next = new Set(violations.map(v => v.id))
    saveReadIds(next)
    setReadIds(next)
  }

  const displayed = filter === 'unread'
    ? violations.filter(v => !readIds.has(v.id))
    : violations

  const unreadCount = violations.filter(v => !readIds.has(v.id)).length

  return (
    <div style={{ padding: '28px 32px', maxWidth: 860, margin: '0 auto', fontFamily: 'Inter, sans-serif' }}>
      {/* Page header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Bell size={20} color="#374151" strokeWidth={2} />
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#111827' }}>Notifications</h1>
          {unreadCount > 0 && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: '#fef2f2', color: '#ef4444' }}>
              {unreadCount} new
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Filter tabs */}
          <div style={{ display: 'flex', background: '#f3f4f6', borderRadius: 8, padding: 3, gap: 2 }}>
            {['all', 'unread'].map(f => (
              <button key={f} onClick={() => setFilter(f)}
                style={{
                  padding: '4px 12px', borderRadius: 6, border: 'none', cursor: 'pointer',
                  fontSize: 12, fontWeight: 600, transition: 'all 0.15s', textTransform: 'capitalize',
                  background: filter === f ? '#fff' : 'transparent',
                  color: filter === f ? '#111827' : '#6b7280',
                  boxShadow: filter === f ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                }}>
                {f}
              </button>
            ))}
          </div>
          {unreadCount > 0 && (
            <button onClick={markAllRead}
              style={{
                display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 8,
                border: '1px solid #e5e7eb', background: '#fff',
                fontSize: 12, fontWeight: 600, color: '#374151', cursor: 'pointer',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#f9fafb'}
              onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
              <CheckCheck size={13} />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {/* List */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, overflow: 'hidden' }}>
        {loading ? (
          <p style={{ padding: '32px', textAlign: 'center', fontSize: 13, color: '#9ca3af' }}>Loading…</p>
        ) : displayed.length === 0 ? (
          <div style={{ padding: '48px 32px', textAlign: 'center' }}>
            <Bell size={28} color="#d1d5db" style={{ margin: '0 auto 8px' }} />
            <p style={{ fontSize: 13, color: '#9ca3af' }}>{filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}</p>
          </div>
        ) : displayed.map((v, i) => {
          const isRead = readIds.has(v.id)
          const llm    = llmFromUrl(v.url || '')
          return (
            <div key={v.id}
              style={{
                display: 'flex', alignItems: 'flex-start', gap: 14, padding: '14px 20px',
                borderBottom: i < displayed.length - 1 ? '1px solid #f3f4f6' : 'none',
                background: isRead ? '#fff' : 'rgba(37,99,235,0.025)',
                cursor: 'pointer', transition: 'background 0.1s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#f9fafb'}
              onMouseLeave={e => e.currentTarget.style.background = isRead ? '#fff' : 'rgba(37,99,235,0.025)'}
              onClick={() => { markRead(v.id); navigate(`/violations?id=${v.id}`) }}>

              {/* Severity + unread dot */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, paddingTop: 3 }}>
                <SeverityDot action={v.action} size={8} />
                {!isRead && <div style={{ width: 5, height: 5, borderRadius: '50%', background: '#2563eb' }} />}
              </div>

              {/* Content */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#111827', fontFamily: 'monospace' }}>
                    {getFriendlyKeyword(v.keyword)}
                  </span>
                  <TypeBadge type={v.rule_type} />
                  {llm && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#6b7280' }}>
                      <LLMIcon name={llm} />
                      {llm}
                    </span>
                  )}
                  {v.action && (
                    <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#f3f4f6', color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {v.action}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: '#6b7280' }}>
                    {v.user_email || v.user_name || 'Anonymous'}
                  </span>
                  <span style={{ fontSize: 11, color: '#d1d5db' }}>·</span>
                  <span style={{ fontSize: 12, color: '#9ca3af' }}>{relativeTime(v.created_at)}</span>
                </div>
                {v.snippet && (
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#9ca3af', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {v.snippet.slice(0, 120)}
                  </p>
                )}
              </div>

              {/* Mark read */}
              {!isRead && (
                <button
                  onClick={e => { e.stopPropagation(); markRead(v.id) }}
                  title="Mark as read"
                  style={{
                    width: 28, height: 28, borderRadius: 6, border: 'none', background: 'transparent',
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    transition: 'background 0.1s', flexShrink: 0,
                  }}
                  onMouseEnter={e => { e.stopPropagation(); e.currentTarget.style.background = '#f3f4f6' }}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <Check size={14} color="#9ca3af" />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
