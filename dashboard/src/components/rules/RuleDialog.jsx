import { useState } from 'react'
import api from '../../lib/api'
import Dialog from '../ui/Dialog'
import Switch from '../ui/Switch'
import Button from '../ui/Button'
import ChipInput from './ChipInput'
import ScopeTargetSelect from './ScopeTargetSelect'
import { PII_PATTERNS, PII_SUBTYPES, detectPiiSubtype, isValidRegex } from './ruleModel'

const TYPES = [
  ['keyword', 'Keyword', 'Words or phrases'],
  ['pii', 'PII', 'Built-in identifiers'],
  ['file', 'File upload', 'Files sent to an LLM'],
  ['code', 'Code', 'Source code blocks'],
  ['regex', 'Regex', 'Custom pattern'],
]
const MATCHES = [
  ['exact', 'Exact word', 'Whole word or phrase only. "hell" does not match "hello".'],
  ['contains', 'Contains', 'Any text that includes the keyword, inside longer words too.'],
]
const ACTIONS = [
  ['hard_block', 'Hard block', 'Message is stopped', 'var(--ds-block-bar)'],
  ['warn', 'Warn', 'User must confirm', 'var(--ds-warn-bar)'],
  ['redact', 'Redact', 'Match is masked', 'var(--ds-redact-bar)'],
  ['silent_log', 'Silent log', 'Recorded only', 'var(--ds-text-4)'],
]
const SCOPES = [['org', 'Everyone'], ['group', 'Group'], ['user', 'User']]
const NOTIFIES = [['none', 'None'], ['admin', 'Admin'], ['admin_manager', 'Admin + manager']]

function Field({ label, htmlFor, children, error, hint, hintId }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      {htmlFor ? <label htmlFor={htmlFor} className="ds-label">{label}</label> : <span className="ds-label">{label}</span>}
      {children}
      {hint && <span id={hintId} className="ds-caption">{hint}</span>}
      {error && <span className="ds-error" role="alert">{error}</span>}
    </div>
  )
}

function Segments({ options, value, onChange, label }) {
  return (
    <div className="ds-seg-wide" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={`ds-seg${value === v ? ' on' : ''}`} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  )
}

// New or edit. `onSaved(message)` after a successful save; `onEditExisting(id)`
// when the admin chooses to open the rule a duplicate collided with.
export default function RuleDialog({ rule, onClose, onSaved, onEditExisting, existingKeywords = [] }) {
  const isEdit = !!rule
  const initialPii = rule?.rule_type === 'pii' ? detectPiiSubtype(rule.keyword) : 'SSN'
  const initialPiiRegex = rule?.rule_type === 'pii' && initialPii === 'Custom' && /[\\^$.|?*+()[\]{}]/.test(rule.keyword)

  const [type, setType] = useState(rule?.rule_type || 'keyword')
  const [keywords, setKeywords] = useState(rule?.rule_type === 'keyword' ? [rule.keyword] : [])
  const [matchMode, setMatchMode] = useState(rule?.match_mode || 'exact')
  const [piiSubtype, setPiiSubtype] = useState(initialPii)
  const [customPiiMode, setCustomPiiMode] = useState(initialPiiRegex ? 'regex' : 'keyword')
  const [customPiiKeywords, setCustomPiiKeywords] = useState(rule?.rule_type === 'pii' && initialPii === 'Custom' && !initialPiiRegex ? [rule.keyword] : [])
  const [customPiiRegex, setCustomPiiRegex] = useState(initialPiiRegex ? rule.keyword : '')
  const [codePatterns, setCodePatterns] = useState(rule?.rule_type === 'code' ? [rule.keyword] : [])
  const [regex, setRegex] = useState(rule?.rule_type === 'regex' ? rule.keyword : '')
  const [regexTest, setRegexTest] = useState('')
  const [action, setAction] = useState(rule?.action || 'warn')
  const [scope, setScope] = useState(rule?.scope || 'org')
  const [scopeId, setScopeId] = useState(rule?.scope_id ?? null)
  const [notify, setNotify] = useState(rule?.notify || 'none')
  const [note, setNote] = useState(rule?.note || '')
  const [enabled, setEnabled] = useState(rule ? rule.enabled !== false : true)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [conflictId, setConflictId] = useState(null)

  const changeScope = (s) => { setScope(s); setScopeId(null) }

  function validate() {
    const e = {}
    if (type === 'keyword' && keywords.length === 0) e.keywords = 'Add at least one keyword.'
    if (type === 'code' && codePatterns.length === 0) e.code = 'Add at least one pattern.'
    if (type === 'regex') {
      if (!regex.trim()) e.regex = 'Enter a pattern.'
      else if (!isValidRegex(regex.trim())) e.regex = 'This is not a valid pattern.'
    }
    if (type === 'pii' && piiSubtype === 'Custom') {
      if (customPiiMode === 'keyword' && customPiiKeywords.length === 0) e.pii = 'Add at least one keyword.'
      if (customPiiMode === 'regex' && !customPiiRegex.trim()) e.pii = 'Enter a pattern.'
      else if (customPiiMode === 'regex' && !isValidRegex(customPiiRegex.trim())) e.pii = 'This is not a valid pattern.'
    }
    if (scope !== 'org' && !scopeId) e.scope = `Choose a ${scope}.`
    return e
  }

  async function save(e) {
    e?.preventDefault()
    const found = validate()
    setErrors(found)
    setConflictId(null)
    if (Object.keys(found).length) return

    const base = { action, note: note.trim() || null, rule_type: type, notify, scope, scope_id: scope === 'org' ? null : scopeId, match_mode: matchMode, enabled }
    let single = null
    let batch = null
    if (type === 'keyword') { if (isEdit) single = keywords[0]; else batch = keywords }
    else if (type === 'code') { if (isEdit) single = codePatterns[0]; else batch = codePatterns }
    else if (type === 'regex') single = regex.trim()
    else if (type === 'file') single = 'file_upload'
    else if (piiSubtype !== 'Custom') { single = PII_PATTERNS[piiSubtype]; base.label = piiSubtype }
    else {
      base.label = 'Custom'
      if (customPiiMode === 'regex') single = customPiiRegex.trim()
      else if (isEdit) single = customPiiKeywords[0]
      else batch = customPiiKeywords
    }

    setSaving(true)
    try {
      let message
      if (isEdit) {
        await api.patch(`/rules/${rule.id}`, { ...base, keyword: single })
        message = 'Rule saved'
      } else if (batch) {
        const { data } = await api.post('/rules/batch', { ...base, keywords: batch })
        const added = data.rules.length
        const skipped = data.skipped?.length ?? 0
        message = `${added} rule${added === 1 ? '' : 's'} added${skipped ? `, ${skipped} already existed` : ''}`
      } else {
        await api.post('/rules', { ...base, keyword: single })
        message = 'Rule added'
      }
      onSaved(message)
      onClose()
    } catch (err) {
      const data = err.response?.data
      if (err.response?.status === 409 && data?.existing_id) setConflictId(data.existing_id)
      setErrors({ form: data?.error || 'Could not save the rule.' })
    } finally {
      setSaving(false)
    }
  }

  const regexTestResult = regexTest && regex.trim() && isValidRegex(regex.trim())
    ? (new RegExp(regex.trim(), 'i').test(regexTest) ? 'Matches' : 'No match') : null

  const footer = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Switch checked={enabled} onChange={setEnabled} label="Start rule active" />
        <span style={{ fontSize: 13, color: 'var(--ds-text-2)' }}>{enabled ? (isEdit ? 'Rule is active' : 'Rule starts active') : (isEdit ? 'Rule is paused' : 'Save as paused')}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button onClick={onClose} style={{ height: 38, padding: '0 16px' }}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={saving} style={{ height: 38, padding: '0 16px' }}>
          {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save rule'}
        </Button>
      </div>
    </>
  )

  return (
    <Dialog title={isEdit ? 'Edit rule' : 'New rule'} helper="Applies to every connected browser within a minute of saving." onClose={onClose} footer={footer}>
      <form onSubmit={save} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>

        <Field label="Rule type">
          <div role="radiogroup" aria-label="Rule type" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: 8 }}>
            {TYPES.map(([v, l, hint]) => (
              <button key={v} type="button" role="radio" aria-checked={type === v} className={`ds-tile${type === v ? ' on' : ''}`} onClick={() => setType(v)}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{l}</span>
                <span style={{ fontSize: 11, color: 'var(--ds-text-3)', lineHeight: 1.3 }}>{hint}</span>
              </button>
            ))}
          </div>
        </Field>

        {type === 'keyword' && (
          <Field label={isEdit ? 'Keyword' : 'Keywords'} htmlFor="rule-keywords" error={errors.keywords}
            hint={isEdit ? 'Matching is case-insensitive.' : 'Press Enter or comma to add. Matching is case-insensitive.'} hintId="rule-keywords-hint">
            {isEdit
              ? <input id="rule-keywords" className="ds-input" value={keywords[0] || ''} onChange={e => setKeywords([e.target.value])} aria-describedby="rule-keywords-hint" />
              : <ChipInput id="rule-keywords" values={keywords} onChange={setKeywords} placeholder="Add a keyword" existing={existingKeywords} invalid={!!errors.keywords} describedBy="rule-keywords-hint" />}
          </Field>
        )}

        {type === 'pii' && (
          <>
            <Field label="Identifier" htmlFor="rule-pii">
              <select id="rule-pii" className="ds-select" value={piiSubtype} onChange={e => setPiiSubtype(e.target.value)} style={{ width: '100%', height: 40 }}>
                {PII_SUBTYPES.map(s => <option key={s} value={s}>{s === 'Custom' ? 'Custom identifier' : s}</option>)}
              </select>
              {piiSubtype !== 'Custom' && (
                <input readOnly aria-label="Pattern used" className="ds-input mono" value={PII_PATTERNS[piiSubtype]} style={{ background: 'var(--ds-subtle)', color: 'var(--ds-text-2)' }} />
              )}
            </Field>
            {piiSubtype === 'Custom' && (
              <Field label="Custom identifier" error={errors.pii}>
                <Segments label="Custom identifier kind" options={[['keyword', 'Keywords'], ['regex', 'Pattern']]} value={customPiiMode} onChange={setCustomPiiMode} />
                {customPiiMode === 'keyword'
                  ? (isEdit
                    ? <input aria-label="Keyword" className="ds-input" value={customPiiKeywords[0] || ''} onChange={e => setCustomPiiKeywords([e.target.value])} />
                    : <ChipInput values={customPiiKeywords} onChange={setCustomPiiKeywords} placeholder="Add a keyword" existing={existingKeywords} invalid={!!errors.pii} />)
                  : <input aria-label="Pattern" className="ds-input mono" value={customPiiRegex} onChange={e => setCustomPiiRegex(e.target.value)} placeholder={String.raw`e.g. \bEMP-\d{6}\b`} />}
              </Field>
            )}
          </>
        )}

        {type === 'file' && (
          <p className="ds-caption" style={{ margin: 0, padding: '10px 12px', background: 'var(--ds-subtle)', border: '1px solid var(--ds-border)', borderRadius: 8 }}>
            Triggers when someone attaches, drops or pastes a file into an AI tool, or opens its file picker.
          </p>
        )}

        {type === 'code' && (
          <Field label={isEdit ? 'Pattern' : 'Patterns'} htmlFor="rule-code" error={errors.code} hint="Text that appears in code, for example DROP TABLE or eval(." hintId="rule-code-hint">
            {isEdit
              ? <input id="rule-code" className="ds-input mono" value={codePatterns[0] || ''} onChange={e => setCodePatterns([e.target.value])} aria-describedby="rule-code-hint" />
              : <ChipInput id="rule-code" values={codePatterns} onChange={setCodePatterns} placeholder="Add a pattern" invalid={!!errors.code} describedBy="rule-code-hint" />}
          </Field>
        )}

        {type === 'regex' && (
          <Field label="Pattern" htmlFor="rule-regex" error={errors.regex} hint="JavaScript regular expression, matched case-insensitively." hintId="rule-regex-hint">
            <input id="rule-regex" className="ds-input mono" value={regex} onChange={e => setRegex(e.target.value)} placeholder={String.raw`e.g. \b\d{3}-\d{2}-\d{4}\b`} aria-describedby="rule-regex-hint" aria-invalid={!!errors.regex || undefined} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input aria-label="Test text" className="ds-input" value={regexTest} onChange={e => setRegexTest(e.target.value)} placeholder="Try it on some text" />
              {regexTestResult && <span className="ds-caption" style={{ whiteSpace: 'nowrap', color: regexTestResult === 'Matches' ? 'var(--ds-accent)' : 'var(--ds-text-3)' }}>{regexTestResult}</span>}
            </div>
          </Field>
        )}

        {(type === 'keyword' || type === 'code' || (type === 'pii' && piiSubtype === 'Custom' && customPiiMode === 'keyword')) && (
          <Field label="Match">
            <div role="radiogroup" aria-label="Match" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
              {MATCHES.map(([v, l, hint]) => (
                <label key={v} className={`ds-tile${matchMode === v ? ' on' : ''}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <input type="radio" name="rule-match" checked={matchMode === v} onChange={() => setMatchMode(v)} style={{ width: 16, height: 16, margin: '2px 0 0', accentColor: 'var(--ds-accent)' }} />
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{l}</span>
                    <span style={{ fontSize: 11, color: 'var(--ds-text-3)', lineHeight: 1.3 }}>{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </Field>
        )}

        <Field label="Action">
          <div role="radiogroup" aria-label="Action" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
            {ACTIONS.map(([v, l, hint, dot]) => (
              <button key={v} type="button" role="radio" aria-checked={action === v} className={`ds-tile${action === v ? ' on' : ''}`} onClick={() => setAction(v)}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 600 }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: dot }} />{l}
                </span>
                <span style={{ fontSize: 11, color: 'var(--ds-text-3)', lineHeight: 1.3 }}>{hint}</span>
              </button>
            ))}
          </div>
        </Field>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <Field label="Applies to" error={errors.scope}>
            <Segments label="Applies to" options={SCOPES} value={scope} onChange={changeScope} />
            {scope !== 'org' && <ScopeTargetSelect id="rule-scope-target" scope={scope} value={scopeId} onChange={setScopeId} invalid={!!errors.scope} />}
          </Field>
          <Field label="Notify on violation">
            <Segments label="Notify on violation" options={NOTIFIES} value={notify} onChange={setNotify} />
          </Field>
        </div>

        <Field label={<>Internal note <span style={{ fontWeight: 500, letterSpacing: 0, textTransform: 'none', color: 'var(--ds-text-4)' }}>(optional)</span></>} htmlFor="rule-note">
          <input id="rule-note" className="ds-input" value={note} onChange={e => setNote(e.target.value)} maxLength={2000} placeholder="Why this rule exists, for other admins" />
        </Field>

        {errors.form && (
          <div role="alert" style={{ fontSize: 13, color: 'var(--ds-block-fg)', background: 'var(--ds-block-bg)', borderRadius: 8, padding: '10px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span>{errors.form}</span>
            {conflictId && onEditExisting && (
              <button type="button" className="ds-btn sm" onClick={() => onEditExisting(conflictId)}>Edit existing rule</button>
            )}
          </div>
        )}
      </form>
    </Dialog>
  )
}
