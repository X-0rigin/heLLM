import { useNavigate } from 'react-router-dom'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import Modal from './Modal'
import Badge from './Badge'
import {
  SEVERITY, STATUS_CONFIG, llmFromUrl, relativeTime, formatFull, highlightKeyword, highlightRedacted,
  SeverityDot, LLMIcon, TypeBadge,
} from '../lib/violationUtils'

function exportSingleCSV(v) {
  const headers = ['id', 'keyword', 'action', 'rule_type', 'url', 'snippet', 'created_at']
  const row = headers.map(h => `"${(v[h] || '').toString().replace(/"/g, '""')}"`).join(',')
  const blob = new Blob([[headers.join(','), row].join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `hellm-violation-${v.id}.csv`
  a.click()
}

export default function ViolationDetailModal({ v, onClose, onStatusChange }) {
  const navigate  = useNavigate()
  const severity  = SEVERITY[v.action] || { color: '#94a3b8', label: 'Violation' }
  const llmName   = llmFromUrl(v.url)
  const ruleType  = v.rule_type || 'keyword'
  const curStatus = v.status || 'open'

  return (
    <Modal title="Violation Detail" onClose={onClose} wide>
      {/* Status selector */}
      <div className="flex items-center gap-3 mb-4">
        <span className="text-[10px] uppercase tracking-widest font-medium" style={{ color: 'var(--t4)' }}>Status</span>
        <div className="flex gap-1.5">
          {['open', 'resolved', 'dismissed'].map(s => {
            const cfg    = STATUS_CONFIG[s]
            const active = curStatus === s
            return (
              <button key={s} onClick={() => onStatusChange?.(s)}
                style={{
                  padding: '3px 12px', borderRadius: 20, fontSize: 11, fontWeight: 500,
                  color:      active ? cfg.color              : 'var(--t4)',
                  background: active ? cfg.bg                 : 'transparent',
                  border:     `1px solid ${active ? cfg.border : 'var(--border-input)'}`,
                  cursor: 'pointer', transition: 'all 0.15s',
                }}>
                {cfg.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Severity banner */}
      <div
        className="flex items-center gap-3 rounded-lg px-4 py-3 mb-5"
        style={{ background: `${severity.color}14`, border: `1px solid ${severity.color}30` }}>
        <SeverityDot action={v.action} size={10} />
        <div>
          <p className="text-sm font-semibold" style={{ color: 'var(--t1)' }}>{severity.label}</p>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--t4)' }}>
            {relativeTime(v.created_at)} · {formatFull(v.created_at)}
          </p>
        </div>
      </div>

      {/* Details grid */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 mb-5">
        {[
          ['Rule Triggered', <span key="kw" className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium border tracking-wide" style={{ background: '#f1f5f9', color: '#64748b', borderColor: '#e2e8f0' }}>{v.keyword}</span>],
          ['Rule Type',      <TypeBadge key="type" type={ruleType} />],
          ['Action Taken',   <Badge key="action" value={v.action} />],
          ['LLM Used', llmName
            ? <span key="llm" className="flex items-center gap-1.5 text-sm" style={{ color: 'var(--t2)' }}><LLMIcon name={llmName} />{llmName}</span>
            : <span key="llm" className="text-sm" style={{ color: 'var(--t5)' }}>—</span>
          ],
          ['Notified', <span key="notify" className="text-sm" style={{ color: 'var(--t3)' }}>
            {v.notify ? v.notify.replace('_', ' + ') : 'None'}
          </span>],
        ].map(([label, val]) => (
          <div key={label}>
            <p className="text-[10px] uppercase tracking-widest font-medium mb-1.5"
               style={{ color: 'var(--t4)' }}>{label}</p>
            <div className="flex items-center">{val}</div>
          </div>
        ))}
      </div>

      {/* URL */}
      {v.url && (
        <div className="mb-5">
          <p className="text-[10px] uppercase tracking-widest font-medium mb-1.5"
             style={{ color: 'var(--t4)' }}>URL</p>
          <a href={v.url} target="_blank" rel="noreferrer"
            className="flex items-center gap-1.5 font-mono text-xs break-all hover:underline"
            style={{ color: 'var(--t3)' }}>
            {v.url.length > 80 ? v.url.slice(0, 80) + '…' : v.url}
            <ExternalLink size={10} style={{ flexShrink: 0 }} />
          </a>
        </div>
      )}

      {/* Prompt snippet */}
      {v.action === 'redact' ? (
        <>
          <div className="mb-4">
            <p className="text-[10px] uppercase tracking-widest font-medium mb-1.5" style={{ color: 'var(--t4)' }}>
              Original
            </p>
            <div
              className="rounded-lg p-3 font-mono text-xs leading-relaxed"
              style={{
                background: 'var(--bg-code)', border: '1px solid var(--border)',
                color: 'var(--t2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}>
              {v.original_snippet ? highlightKeyword(v.original_snippet, v.keyword) : '—'}
            </div>
          </div>
          <div className="mb-5">
            <p className="text-[10px] uppercase tracking-widest font-medium mb-1.5" style={{ color: '#0d9488' }}>
              Sent to LLM
            </p>
            <div
              className="rounded-lg p-3 font-mono text-xs leading-relaxed"
              style={{
                background: 'rgba(13,148,136,0.05)', border: '1px solid rgba(13,148,136,0.2)',
                color: 'var(--t2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}>
              {v.redacted_snippet ? highlightRedacted(v.redacted_snippet) : '—'}
            </div>
          </div>
        </>
      ) : (
        <div className="mb-5">
          <div className="flex items-center gap-2 mb-1.5">
            <p className="text-[10px] uppercase tracking-widest font-medium" style={{ color: 'var(--t4)' }}>
              Prompt Snippet
            </p>
            {v.snippet && (
              <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: '#f59e0b' }}>
                <AlertTriangle size={9} /> Sensitive content
              </span>
            )}
          </div>
          <div
            className="rounded-lg p-3 font-mono text-xs leading-relaxed"
            style={{
              background: 'var(--bg-code)', border: '1px solid var(--border)',
              color: 'var(--t2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            }}>
            {v.snippet ? highlightKeyword(v.snippet, v.keyword) : '—'}
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="flex gap-2 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
        {v.rule_id && (
          <button
            onClick={() => { onClose(); navigate('/rules') }}
            className="flex-1 py-2 rounded-lg text-sm font-medium transition-all"
            style={{ border: '1px solid var(--border-input)', color: 'var(--t2)' }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent-border)'; e.currentTarget.style.color = 'var(--accent)' }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-input)';  e.currentTarget.style.color = 'var(--t2)' }}>
            View Rule
          </button>
        )}
        <button
          onClick={() => exportSingleCSV(v)}
          className="flex-1 py-2 rounded-lg text-sm font-medium transition-all"
          style={{ border: '1px solid var(--border-input)', color: 'var(--t2)' }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--t1)'}
          onMouseLeave={e => e.currentTarget.style.color = 'var(--t2)'}>
          Export
        </button>
      </div>
    </Modal>
  )
}
