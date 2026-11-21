import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, X, ArrowDown, ExternalLink } from 'lucide-react'
import api from '../../lib/api'
import Drawer from '../ui/Drawer'
import Button from '../ui/Button'
import ActionChip from '../overview/ActionChip'
import { TYPE_LABEL } from '../rules/ruleModel'
import { LLM_COLORS, llmName } from '../../lib/llm'
import { relativeTime } from '../../lib/time'
import { exportViolationsCsv } from '../../lib/exportCsv'
import {
  STATUS, ACTION_TINT, violationRef, initials, displayUser, typedText, segments,
  maskedParts, safeHref, fullTimestamp, clockTime,
} from '../../lib/violationView'

const Label = ({ children, htmlFor }) => htmlFor
  ? <label htmlFor={htmlFor} className="ds-label">{children}</label>
  : <span className="ds-label">{children}</span>

function Fact({ label, children, wide }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, gridColumn: wide ? '1 / -1' : undefined }}>
      <Label>{label}</Label>
      {children}
    </div>
  )
}

const TEXT_BOX = { fontFamily: 'var(--ds-mono)', fontSize: 13, lineHeight: 1.6, border: '1px solid var(--ds-border)', borderRadius: 8, padding: '12px 14px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }

export function Highlighted({ v, text }) {
  const tint = ACTION_TINT[v.action] ?? ACTION_TINT.silent_log
  return segments(text, v).map((s, i) => s.hit
    ? <mark key={i} style={{ background: tint.bg, color: tint.fg, borderRadius: 3, padding: '1px 3px' }}>{s.text}</mark>
    : <span key={i}>{s.text}</span>)
}

// What happened to the message after the match, by action.
function Outcome({ v, llm }) {
  if (v.action === 'redact' && v.redacted_snippet) {
    const parts = maskedParts(v.redacted_snippet)
    const masked = parts.filter(p => p.mask).length
    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--ds-text-4)' }}><ArrowDown size={16} aria-hidden="true" /></div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Label>What reached {llm}</Label>
          <span style={{ fontSize: 11, color: 'var(--ds-text-4)' }}>{masked} term{masked === 1 ? '' : 's'} masked</span>
        </div>
        <p style={{ ...TEXT_BOX, background: 'var(--ds-surface)' }}>
          {parts.map((p, i) => p.mask
            ? <span key={i} role="img" aria-label="redacted" style={{ display: 'inline-block', width: `${p.mask}ch`, height: '1em', verticalAlign: '-0.15em', borderRadius: 3, background: 'var(--ds-redact-bar)' }} />
            : <span key={i}>{p.text}</span>)}
        </p>
      </>
    )
  }
  const note = {
    hard_block: `Nothing reached ${llm}. The message was stopped in the browser.`,
    warn: 'The user was warned before sending. heLLM does not record whether they sent the message anyway.',
    silent_log: `Sent to ${llm} unchanged. This rule only records matches.`,
    redact: `The match was masked before the message reached ${llm}.`,
  }[v.action]
  return note ? <p className="ds-caption" style={{ margin: 0 }}>{note}</p> : null
}

function TimelineRow({ dot, children, time, last, muted }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '16px minmax(0,1fr) auto', gap: 10, alignItems: 'start', padding: '6px 0' }}>
      <span aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, alignSelf: 'stretch' }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: dot, marginTop: 6, flex: 'none' }} />
        {!last && <span style={{ width: 1, flex: 1, background: 'var(--ds-border)', minHeight: 14 }} />}
      </span>
      <span style={{ fontSize: 13, color: muted ? 'var(--ds-text-3)' : 'var(--ds-ink)' }}>{children}</span>
      <span className="ds-num" style={{ fontSize: 12, color: 'var(--ds-text-3)', textAlign: 'right', whiteSpace: 'nowrap' }}>{time}</span>
    </div>
  )
}

const ACTION_STEP = {
  hard_block: ['var(--ds-block-bar)', 'Message stopped before it left the browser'],
  warn: ['var(--ds-warn-bar)', 'Warning shown to the user before sending'],
  redact: ['var(--ds-redact-bar)', 'Term redacted before the message left the browser'],
  silent_log: ['var(--ds-text-4)', 'Recorded silently. The message was not changed.'],
}

const REVIEW_VERB = { resolved: 'Marked resolved', dismissed: 'Dismissed', open: 'Reopened' }

// What happened to the violation's email alert (services/alerts.js).
function alertFacts(v) {
  const who = (v.notified_to ?? []).join(', ')
  switch (v.notify_outcome) {
    case 'sent': return { fact: `Emailed ${who}`, dot: 'var(--ds-ok)', line: `Alert emailed to ${who}`, time: v.notified_at }
    case 'throttled': return { fact: 'Held back', dot: '#CDD3CF', line: 'Alert held back: the same address had one for this action in the last 10 minutes. The next alert counts it.' }
    case 'failed': return { fact: 'Email failed', dot: 'var(--ds-block-bar)', line: 'The alert email could not be sent.' }
    case 'no_recipient': return { fact: 'No one: no alert address set', dot: '#CDD3CF', line: 'No alert sent. Set a default alert email in Settings.' }
    case 'off': return { fact: 'No one (alert settings)', dot: '#CDD3CF', line: 'No alert sent. Alerts are off for this action and the rule does not ask for one.' }
    default: return { fact: 'Not recorded', dot: '#CDD3CF', line: 'Recorded before email alerts were available.' }
  }
}

export default function ViolationDrawer({ violation: v, onClose, onPrev, onNext, onChanged }) {
  const [note, setNote] = useState(v.review_note || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [noteState, setNoteState] = useState(null) // 'saving' | 'saved'

  useEffect(() => { setNote(v.review_note || ''); setError(null); setNoteState(null) }, [v.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Arrow keys step through the list unless the admin is typing.
  useEffect(() => {
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return
      if (e.key === 'ArrowLeft' && onPrev) onPrev()
      if (e.key === 'ArrowRight' && onNext) onNext()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onPrev, onNext])

  const noteDirty = note.trim() !== (v.review_note || '')

  async function patch(body) {
    setError(null)
    const { data } = await api.patch(`/violations/${v.id}`, body)
    onChanged(data)
    return data
  }

  async function setStatus(status) {
    if (saving || status === v.status) return
    setSaving(true)
    try { await patch(noteDirty ? { status, review_note: note } : { status }) }
    catch (e) { setError(e.response?.data?.error || 'Could not update the status.') }
    finally { setSaving(false) }
  }

  async function saveNote() {
    if (!noteDirty) return
    setNoteState('saving')
    try { await patch({ review_note: note }); setNoteState('saved') }
    catch (e) { setNoteState(null); setError(e.response?.data?.error || 'Could not save the note.') }
  }

  const llm = llmName(v.url)
  const href = safeHref(v.url)
  const typed = typedText(v)
  const isFile = v.rule_type === 'file' || v.keyword === 'file_upload'
  const titleId = `violation-${v.id}-title`
  const alert = alertFacts(v)

  const header = (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, padding: '20px 24px 16px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 id={titleId} style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Violation</h2>
          <span className="ds-mono" style={{ fontSize: 12, color: 'var(--ds-text-3)' }}>{violationRef(v.id)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--ds-text-3)', flexWrap: 'wrap' }}>
          <ActionChip action={v.action} />
          <span>{relativeTime(v.created_at)} · {fullTimestamp(v.created_at)}</span>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <button type="button" className="ds-ibtn" aria-label="Previous violation" onClick={onPrev} disabled={!onPrev} style={{ opacity: onPrev ? 1 : 0.35 }}><ChevronLeft size={18} /></button>
        <button type="button" className="ds-ibtn" aria-label="Next violation" onClick={onNext} disabled={!onNext} style={{ opacity: onNext ? 1 : 0.35 }}><ChevronRight size={18} /></button>
        <button type="button" className="ds-ibtn" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
    </div>
  )

  const footer = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 13 }}>
        {v.rule_id && <Link to={`/rules?rule=${v.rule_id}`} className="ds-link">Open rule</Link>}
        <button type="button" className="ds-link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 500 }}
          onClick={() => exportViolationsCsv([v], `hellm-${violationRef(v.id)}.csv`)}>Export</button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button onClick={() => setStatus('dismissed')} disabled={saving || v.status === 'dismissed'} style={{ height: 38, padding: '0 16px' }}>Dismiss</Button>
        <Button variant="primary" onClick={() => setStatus(v.status === 'resolved' ? 'open' : 'resolved')} disabled={saving} style={{ height: 38, padding: '0 16px' }}>
          {v.status === 'resolved' ? 'Reopen' : 'Mark resolved'}
        </Button>
      </div>
    </>
  )

  return (
    <Drawer labelledBy={titleId} onClose={onClose} header={header} footer={footer}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Label>Review status</Label>
        <div className="ds-seg-wide" role="radiogroup" aria-label="Review status">
          {Object.entries(STATUS).map(([id, s]) => (
            <button key={id} type="button" role="radio" aria-checked={v.status === id} className={`ds-seg${v.status === id ? ' on' : ''}`}
              onClick={() => setStatus(id)} disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: s.dot }} />{s.label}
            </button>
          ))}
        </div>
        {error && <span className="ds-error" role="alert">{error}</span>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px 20px' }}>
        <Fact label="User">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 999, background: 'var(--ds-muted)', color: 'var(--ds-text-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600, flex: 'none' }}>{initials(displayUser(v))}</span>
            {v.user_id
              ? <Link to={`/users/${v.user_id}`} title={v.user_email} style={{ fontSize: 13, fontWeight: 500, color: 'var(--ds-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayUser(v)}</Link>
              : <span title={v.user_email} style={{ fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayUser(v)}</span>}
          </span>
        </Fact>
        <Fact label="LLM">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, height: 24 }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: LLM_COLORS[llm] }} />{llm}
          </span>
        </Fact>
        <Fact label="Rule triggered">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {v.rule_id
              ? <Link to={`/rules?rule=${v.rule_id}`} className="ds-term">{v.rule_label && v.rule_label !== 'Custom' ? v.rule_label : (v.rule_keyword || v.keyword)}</Link>
              : <span className="ds-term">{v.keyword}</span>}
            <span style={{ fontSize: 12, color: 'var(--ds-text-3)' }}>
              {v.rule_id
                ? [TYPE_LABEL[v.rule_type] || 'Keyword', (v.rule_type === 'keyword' || v.rule_type === 'code') && (v.match_mode === 'contains' ? 'contains' : 'exact word')].filter(Boolean).join(' · ')
                : 'No linked rule'}
            </span>
          </span>
        </Fact>
        <Fact label="Notified">
          <span style={{ fontSize: 13, color: 'var(--ds-text-3)', minHeight: 24, display: 'flex', alignItems: 'center' }}>{alert.fact}</span>
        </Fact>
        <Fact label="Page" wide>
          {href
            ? <a href={href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'var(--ds-mono)', fontSize: 12, color: 'var(--ds-text-2)', minWidth: 0 }}>
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{href.replace(/^https?:\/\//, '')}</span>
                <ExternalLink size={13} aria-hidden="true" style={{ flex: 'none' }} />
                <span className="ds-sr-only">(opens in a new tab)</span>
              </a>
            : <span className="ds-mono" style={{ fontSize: 12, color: 'var(--ds-text-3)' }}>{v.url || 'Not recorded'}</span>}
        </Fact>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Label>{isFile ? 'What the user tried' : 'What the user typed'}</Label>
          {!isFile && <span style={{ fontSize: 11, color: 'var(--ds-text-4)' }}>Matched text highlighted</span>}
        </div>
        <p style={{ ...TEXT_BOX, background: 'var(--ds-subtle)' }}>
          {typed ? <Highlighted v={v} text={typed} /> : <span style={{ color: 'var(--ds-text-4)' }}>No text recorded</span>}
        </p>
        <Outcome v={v} llm={llm === 'Other' ? 'the AI tool' : llm} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Label>Timeline</Label>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <TimelineRow dot="var(--ds-text-2)" time={clockTime(v.created_at)}>Match detected by the extension</TimelineRow>
          <TimelineRow dot={ACTION_STEP[v.action]?.[0] ?? 'var(--ds-text-4)'} time={clockTime(v.created_at)}>{ACTION_STEP[v.action]?.[1] ?? v.action}</TimelineRow>
          <TimelineRow dot={alert.dot} muted={v.notify_outcome !== 'sent'} last={!v.reviewed_at} time={alert.time ? clockTime(alert.time) : undefined}>{alert.line}</TimelineRow>
          {v.reviewed_at && (
            <TimelineRow dot={STATUS[v.status]?.dot} last time={new Date(v.reviewed_at).toDateString() === new Date(v.created_at).toDateString() ? clockTime(v.reviewed_at) : fullTimestamp(v.reviewed_at)}>
              {REVIEW_VERB[v.status]}{v.reviewed_by_name ? ` by ${v.reviewed_by_name}` : ''}
            </TimelineRow>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Label htmlFor="vd-note">Reviewer note <span style={{ fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--ds-text-4)' }}>(optional)</span></Label>
          {noteState && <span aria-live="polite" style={{ fontSize: 11, color: 'var(--ds-text-4)' }}>{noteState === 'saving' ? 'Saving…' : 'Saved'}</span>}
        </div>
        <textarea id="vd-note" className="ds-input" rows={2} maxLength={2000} value={note}
          onChange={e => { setNote(e.target.value); setNoteState(null) }} onBlur={saveNote}
          placeholder="Context for other admins, e.g. test traffic, false positive"
          style={{ height: 'auto', padding: '10px 12px', resize: 'vertical', fontFamily: 'inherit' }} />
      </div>
    </Drawer>
  )
}
