import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Upload, Search, Pencil, X } from 'lucide-react'
import api from '../lib/api'
import MoreMenu from '../components/ui/MoreMenu'
import Button from '../components/ui/Button'
import Dialog from '../components/ui/Dialog'
import FilterMenu from '../components/ui/FilterMenu'
import { Toast } from '../components/Controls'
import UserDialog from '../components/users/UserDialog'
import ImportUsersDialog from '../components/users/ImportUsersDialog'
import CredentialsDialog from '../components/users/CredentialsDialog'
import { ROLE_TILES, ROLE_LABEL, extensionState, canResend, canResetPassword } from '../components/users/userModel'
import { useAuth } from '../lib/auth'
import { initials } from '../lib/violationView'
import { relativeTime } from '../lib/time'

const PAGE_SIZE = 25
const GRID = '36px minmax(0,2fr) 110px 140px 120px 170px 110px 72px'
const ROLE_TABS = [['', 'All'], ['owner', 'Owner'], ['admin', 'Admin'], ['manager', 'Manager'], ['employee', 'Employee']]
const STATUS_OPTIONS = [['', 'All'], ['active', 'active'], ['inactive', 'deactivated']]
const EXT = {
  active: { dot: 'var(--ds-ok)', label: 'Signed in' },
  stale:  { dot: 'var(--ds-warn-bar)', label: 'Not seen this week' },
  never:  { dot: '#CDD3CF', label: 'Not signed in' },
}

function Cell({ label, value, extra, caption, valueColor, last }) {
  return (
    <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 8, borderRight: last ? 0 : '1px solid var(--ds-hairline)' }} className="ds-kpi">
      <div className="ds-label">{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span className="ds-num" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1, color: valueColor }}>{value}</span>
        {extra && <span className="ds-caption">{extra}</span>}
      </div>
      <div className="ds-caption">{caption}</div>
    </div>
  )
}

function RowMenu({ user, canReset, onView, onResend, onReset, onToggleActive }) {
  return (
    <MoreMenu label={`More actions for ${user.email}`} minWidth={180} items={[
      { label: 'View profile', onSelect: onView },
      { label: 'Resend invitation', onSelect: onResend, hidden: !canResend(user) },
      { label: 'Reset password', onSelect: onReset, hidden: !canReset },
      { label: user.status === 'active' ? 'Deactivate' : 'Reactivate', onSelect: onToggleActive, danger: user.status === 'active', hidden: user.role === 'owner' },
    ]} />
  )
}

function ChooseDialog({ title, helper, confirm, onClose, onConfirm, children, danger }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function go() {
    setBusy(true); setError(null)
    try { await onConfirm(); onClose() } catch (e) { setError(e.message || 'Something went wrong.'); setBusy(false) }
  }
  return (
    <Dialog title={title} helper={helper} width={480} onClose={onClose}
      footer={<><span /><div style={{ display: 'flex', gap: 8 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant={danger ? undefined : 'primary'} className={danger ? 'danger' : ''} onClick={go} disabled={busy}>{busy ? 'Working…' : confirm}</Button>
      </div></>}>
      {children}
      {error && <p className="ds-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
    </Dialog>
  )
}

const apiError = (e, fallback) => {
  const d = e.response?.data
  return new Error(d?.owners ? `${d.error}: ${d.owners.join(', ')}.` : d?.error || fallback)
}

export default function Users() {
  const navigate = useNavigate()
  const { user: me } = useAuth()
  const [users, setUsers] = useState([])
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [roleTab, setRoleTab] = useState('')
  const [query, setQuery] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState(new Set())
  const [dialog, setDialog] = useState(null)
  const [credentials, setCredentials] = useState(null)
  const [toast, setToast] = useState(null)
  const masterRef = useRef(null)

  const notify = useCallback((message, type = 'success') => { setToast({ message, type }); setTimeout(() => setToast(null), 3500) }, [])

  const load = useCallback(() => Promise.all([
    api.get('/users').then(r => setUsers(r.data.users)),
    api.get('/groups').then(r => setGroups(r.data.groups ?? [])),
  ]).then(() => setLoadError(null)).catch(() => setLoadError('Could not load users.')).finally(() => setLoading(false)), [])
  useEffect(() => { load() }, [load])

  useEffect(() => { setPage(0); setSelected(new Set()) }, [roleTab, query, groupFilter, statusFilter])

  const counts = useMemo(() => {
    const c = { '': users.length }
    users.forEach(u => { c[u.role] = (c[u.role] ?? 0) + 1 })
    return c
  }, [users])
  const activeUsers = users.filter(u => u.status === 'active')
  const protectedCount = activeUsers.filter(u => extensionState(u) === 'active').length
  const neverCount = activeUsers.filter(u => extensionState(u) === 'never').length

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return users
      .filter(u => !roleTab || u.role === roleTab)
      .filter(u => !statusFilter || u.status === statusFilter)
      .filter(u => !groupFilter || u.groups.some(g => String(g.id) === groupFilter))
      .filter(u => !q || `${u.name ?? ''} ${u.email}`.toLowerCase().includes(q))
  }, [users, roleTab, statusFilter, groupFilter, query])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)
  const visibleIds = visible.map(u => u.id)
  const allChecked = visibleIds.length > 0 && visibleIds.every(id => selected.has(id))
  const someChecked = !allChecked && visibleIds.some(id => selected.has(id))
  useEffect(() => { if (masterRef.current) masterRef.current.indeterminate = someChecked }, [someChecked])
  const toggleRow = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const selectedUsers = users.filter(u => selected.has(u.id))
  const selectedIds = selectedUsers.map(u => u.id)

  const afterSave = (message, creds) => { notify(message); if (creds) setCredentials(creds); load() }

  // Runs a credential action per member. Emailed passwords are counted; any the
  // server could not email come back once and are shown to the admin.
  async function issueCredentials(list, path, nouns) {
    let emailed = 0
    const creds = []
    const failed = []
    for (const u of list) {
      try {
        const { data } = await api.post(`/users/${u.id}/${path}`)
        if (data.emailSent) emailed++
        else creds.push({ email: data.email, tempPassword: data.tempPassword })
      } catch (e) { failed.push(e.response?.data?.error || u.email) }
    }
    if (creds.length) setCredentials(creds)
    load()
    const parts = []
    if (emailed) parts.push(`${emailed} ${nouns} emailed`)
    if (creds.length) parts.push(`${creds.length} to share yourself`)
    if (failed.length) throw new Error(`${parts.length ? parts.join(', ') + '. ' : ''}Failed: ${failed.join('; ')}`)
    return parts.join(', ')
  }

  async function resend(list) {
    const eligible = list.filter(canResend)
    const skipped = list.length - eligible.length
    const done = await issueCredentials(eligible, 'resend-invite', eligible.length === 1 ? 'invitation' : 'invitations')
    notify(`${done || 'Nothing sent'}${skipped ? `. ${skipped} skipped (already signed in or deactivated)` : ''}`)
  }

  async function resetPasswords(list) {
    const eligible = list.filter(u => canResetPassword(u, me?.id))
    const skipped = list.length - eligible.length
    const done = await issueCredentials(eligible, 'reset-password', eligible.length === 1 ? 'new password' : 'new passwords')
    notify(`${done || 'Nothing reset'}${skipped ? `. ${skipped} skipped (deactivated, or the owner)` : ''}`)
  }

  async function setStatus(list, status) {
    try { await api.patch('/users/bulk', { ids: list.map(u => u.id), status }) } catch (e) { throw apiError(e, 'Could not update users.') }
    notify(`${list.length} user${list.length === 1 ? '' : 's'} ${status === 'active' ? 'reactivated' : 'deactivated'}`)
    setSelected(new Set()); load()
  }

  const groupCount = groups.length
  const summary = loading ? 'Loading…'
    : `${users.length} member${users.length === 1 ? '' : 's'}, ${protectedCount} protected by the extension, ${groupCount} group${groupCount === 1 ? '' : 's'}.`
  const groupOptions = [['', 'All'], ...groups.map(g => [String(g.id), g.name])]

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Users</h1>
          <p className="ds-caption" style={{ margin: 0, fontSize: 13 }}>{summary}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Button onClick={() => setDialog({ kind: 'import' })}><Upload size={16} aria-hidden="true" />Import CSV</Button>
          <Button variant="primary" onClick={() => setDialog({ kind: 'add' })}><Plus size={16} aria-hidden="true" />Add user</Button>
        </div>
      </div>

      <section aria-label="Directory summary" className="ds-card ds-kpis" style={{ overflow: 'hidden' }}>
        <Cell label="Members" value={loading ? '—' : users.length} caption="Accounts in this workspace" />
        <Cell label="Protected" value={loading ? '—' : protectedCount} extra={loading ? null : `of ${activeUsers.length}`} caption="Extension signed in within 7 days" />
        <Cell label="Never signed in" value={loading ? '—' : neverCount} valueColor={neverCount ? 'var(--ds-warn-fg)' : undefined} caption="Not yet covered by any rule" />
        <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="ds-label">Groups</div>
          <span className="ds-num" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1 }}>{loading ? '—' : groupCount}</span>
          {groupCount === 0 ? <Link to="/groups" className="ds-link" style={{ fontSize: 12 }}>Create the first group</Link> : <Link to="/groups" className="ds-link" style={{ fontSize: 12 }}>Manage groups</Link>}
        </div>
      </section>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div className="ds-seg-group" role="tablist" aria-label="Role" style={{ flexWrap: 'wrap' }}>
          {ROLE_TABS.map(([v, l]) => (
            <button key={v || 'all'} type="button" role="tab" aria-selected={roleTab === v} className={`ds-tab${roleTab === v ? ' on' : ''}`} onClick={() => setRoleTab(v)}>
              {l}<span className="ds-num" style={{ fontSize: 11, fontWeight: 600, color: 'var(--ds-text-3)' }}>{counts[v] ?? 0}</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 240, maxWidth: '100%' }}>
            <Search size={16} aria-hidden="true" style={{ position: 'absolute', left: 11, color: 'var(--ds-text-4)' }} />
            <input type="search" className="ds-search" aria-label="Filter users" placeholder="Filter by name or email" value={query} onChange={e => setQuery(e.target.value)}
              style={{ background: 'var(--ds-surface)', paddingLeft: 34, paddingRight: 12 }} />
          </div>
          <FilterMenu label="Group" value={groupFilter} options={groupOptions} onChange={setGroupFilter} />
          <FilterMenu label="Status" value={statusFilter} options={STATUS_OPTIONS} onChange={setStatusFilter} />
        </div>
      </div>

      <section aria-label="Users list" className="ds-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {selected.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 22px', background: 'var(--ds-accent-soft)', borderBottom: '1px solid #D5E8DB', fontSize: 13, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, color: 'var(--ds-accent)' }}>{selected.size} user{selected.size === 1 ? '' : 's'} selected</span>
            <span style={{ flex: 1 }} />
            <Button className="sm" onClick={() => setDialog({ kind: 'group' })} disabled={!groups.length} title={groups.length ? undefined : 'Create a group first'}>Add to group</Button>
            <Button className="sm" onClick={() => setDialog({ kind: 'role' })}>Change role</Button>
            <Button className="sm" onClick={() => setDialog({ kind: 'resend' })}>Resend invitation</Button>
            <Button className="sm" onClick={() => setDialog({ kind: 'reset' })}>Reset password</Button>
            <Button className="sm danger" onClick={() => setDialog({ kind: 'deactivate' })}>Deactivate</Button>
            <button type="button" className="ds-ibtn" aria-label="Clear selection" onClick={() => setSelected(new Set())}><X size={16} /></button>
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <div role="table" aria-label="Users" style={{ minWidth: 980 }}>
            <div role="row" className="ds-label" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '10px 22px', borderBottom: '1px solid var(--ds-hairline)', background: 'var(--ds-subtle)', letterSpacing: '0.06em' }}>
              <span role="columnheader" style={{ display: 'flex' }}>
                <input ref={masterRef} type="checkbox" className="ds-check" aria-label="Select all users on this page" checked={allChecked}
                  onChange={() => setSelected(allChecked ? new Set() : new Set(visibleIds))} />
              </span>
              {['User', 'Role', 'Groups', 'Violations, 14d', 'Extension', 'Status'].map(h => <span key={h} role="columnheader">{h}</span>)}
              <span role="columnheader" className="ds-sr-only">Actions</span>
            </div>
            {loading ? (
              <div className="ds-caption" style={{ padding: 32, textAlign: 'center' }}>Loading users…</div>
            ) : loadError ? (
              <div role="alert" style={{ padding: 32, textAlign: 'center', color: 'var(--ds-block-fg)', fontSize: 13 }}>{loadError}</div>
            ) : visible.length === 0 ? (
              <div style={{ padding: '40px 24px', textAlign: 'center' }}>
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>No users match these filters</p>
                <p className="ds-caption" style={{ margin: '6px 0 0' }}>Try another role, group or status.</p>
              </div>
            ) : visible.map(u => {
              const isSel = selected.has(u.id)
              const ext = extensionState(u)
              const extSub = ext === 'never'
                ? (u.invited_at ? `Invitation sent ${relativeTime(u.invited_at).toLowerCase()}, never used` : 'No invitation sent yet')
                : `Last seen ${relativeTime(u.extension_seen_at).toLowerCase()}`
              return (
                <div key={u.id} role="row" className="ds-row" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center', padding: '10px 22px', minHeight: 60, boxSizing: 'border-box', borderBottom: '1px solid var(--ds-hairline)', fontSize: 13, background: isSel ? '#F7FBF8' : undefined }}>
                  <span role="cell" style={{ display: 'flex' }}>
                    <input type="checkbox" className="ds-check" aria-label={`Select user ${u.email}`} checked={isSel} onChange={() => toggleRow(u.id)} />
                  </span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 999, background: 'var(--ds-muted)', color: 'var(--ds-text-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, flex: 'none' }}>
                      {u.name ? initials(u.name) : u.email[0].toUpperCase()}
                    </span>
                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.3 }}>
                      <Link to={`/users/${u.id}`} style={{ fontWeight: 500, color: 'var(--ds-ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name || u.email}</Link>
                      <span style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name ? u.email : 'No name set'}</span>
                    </span>
                  </span>
                  <span role="cell">
                    <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--ds-text-2)', background: 'var(--ds-muted)', borderRadius: 6, padding: '3px 8px' }}>{ROLE_LABEL[u.role] ?? u.role}</span>
                  </span>
                  <span role="cell" title={u.groups.map(g => g.name).join(', ')} style={{ color: u.groups.length ? 'var(--ds-text-2)' : 'var(--ds-text-4)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {u.groups.length ? u.groups.map(g => g.name).join(', ') : 'None'}
                  </span>
                  <span role="cell" className="ds-num" style={{ color: u.violations_14d ? 'var(--ds-ink)' : 'var(--ds-text-4)' }}>{u.violations_14d}</span>
                  <span role="cell" style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3, minWidth: 0 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ds-text-2)' }}>
                      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: EXT[ext].dot }} />{EXT[ext].label}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--ds-text-4)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={extSub}>{extSub}</span>
                  </span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ds-text-2)' }}>
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: u.status === 'active' ? 'var(--ds-ok)' : 'var(--ds-text-4)' }} />
                    {u.status === 'active' ? 'Active' : 'Deactivated'}
                  </span>
                  <span role="cell" style={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                    <button type="button" className="ds-ibtn" aria-label={`Edit ${u.email}`} onClick={() => setDialog({ kind: 'edit', user: u })}><Pencil size={15} /></button>
                    <RowMenu user={u} canReset={canResetPassword(u, me?.id)} onView={() => navigate(`/users/${u.id}`)}
                      onResend={() => resend([u]).catch(e => notify(e.message, 'error'))}
                      onReset={() => setDialog({ kind: 'reset', list: [u] })}
                      onToggleActive={() => u.status === 'active' ? setDialog({ kind: 'deactivate', list: [u] }) : setStatus([u], 'active').catch(e => notify(e.message, 'error'))} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
        {!loading && filtered.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 22px', fontSize: 12, color: 'var(--ds-text-3)', flexWrap: 'wrap' }}>
            <span className="ds-num">Showing {visible.length} of {filtered.length} user{filtered.length === 1 ? '' : 's'}</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button className="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</Button>
              <Button className="sm" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>Next</Button>
            </div>
          </div>
        )}
      </section>

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <UserDialog key={dialog.user?.id ?? 'new'} user={dialog.user} groups={groups} onClose={() => setDialog(null)} onSaved={afterSave}
          onImport={() => setDialog({ kind: 'import' })} />
      )}
      {dialog?.kind === 'import' && <ImportUsersDialog onClose={() => setDialog(null)} onDone={afterSave} />}
      {dialog?.kind === 'group' && <AddToGroup users={selectedUsers} groups={groups} onClose={() => setDialog(null)} onDone={(m) => { notify(m); setSelected(new Set()); load() }} />}
      {dialog?.kind === 'role' && <ChangeRole users={selectedUsers} onClose={() => setDialog(null)} onDone={(m) => { notify(m); setSelected(new Set()); load() }} />}
      {dialog?.kind === 'resend' && (
        <ChooseDialog title="Resend invitations" confirm="Send" onClose={() => setDialog(null)} onConfirm={() => resend(selectedUsers)}
          helper="Each member gets a new temporary password by email.">
          <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
            {selectedUsers.filter(canResend).length} of {selectedUsers.length} selected can be re-invited. Members who have already signed in or are deactivated are skipped, so nobody is locked out.
          </p>
        </ChooseDialog>
      )}
      {dialog?.kind === 'reset' && (() => {
        const list = dialog.list ?? selectedUsers
        const eligible = list.filter(u => canResetPassword(u, me?.id))
        return (
          <ChooseDialog title={list.length === 1 ? `Reset password for ${list[0].email}` : `Reset passwords for ${list.length} users`} confirm="Reset password"
            onClose={() => setDialog(null)} onConfirm={() => resetPasswords(list)}
            helper="Each member gets a new temporary password and must choose their own at next sign-in.">
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
              Their current password stops working immediately. It is emailed to them when email is available; otherwise you will see it once to share privately.
              {eligible.length < list.length && ` ${list.length - eligible.length} selected will be skipped (deactivated, or the owner).`}
            </p>
          </ChooseDialog>
        )
      })()}
      {dialog?.kind === 'deactivate' && (() => {
        const list = dialog.list ?? selectedUsers
        return (
          <ChooseDialog title={list.length === 1 ? `Deactivate ${list[0].email}` : `Deactivate ${list.length} users`} confirm="Deactivate" danger
            onClose={() => setDialog(null)} onConfirm={() => setStatus(list, 'inactive')}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ds-text-2)' }}>
              They are signed out of the console and the extension at their next request and cannot sign in again until reactivated. Their violation history is kept.
            </p>
          </ChooseDialog>
        )
      })()}
      {credentials && <CredentialsDialog credentials={credentials} onClose={() => setCredentials(null)} />}
      {toast && <Toast message={toast.message} type={toast.type} />}
    </div>
  )
}

function AddToGroup({ users, groups, onClose, onDone }) {
  const [gid, setGid] = useState(groups[0]?.id ?? null)
  return (
    <ChooseDialog title={`Add ${users.length} user${users.length === 1 ? '' : 's'} to a group`} confirm="Add" onClose={onClose}
      onConfirm={async () => {
        try { const { data } = await api.post(`/groups/${gid}/members`, { user_ids: users.map(u => u.id) }); onDone(`${data.added} added to ${groups.find(g => g.id === gid)?.name}`) }
        catch (e) { throw apiError(e, 'Could not add to the group.') }
      }}>
      <label htmlFor="bulk-group" className="ds-label" style={{ display: 'block', marginBottom: 8 }}>Group</label>
      <select id="bulk-group" className="ds-select" style={{ width: '100%', height: 40 }} value={gid ?? ''} onChange={e => setGid(Number(e.target.value))}>
        {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
    </ChooseDialog>
  )
}

function ChangeRole({ users, onClose, onDone }) {
  const [role, setRole] = useState('employee')
  const owners = users.filter(u => u.role === 'owner')
  return (
    <ChooseDialog title={`Change role for ${users.length} user${users.length === 1 ? '' : 's'}`} confirm="Change role" onClose={onClose}
      helper="Admins can sign in to this console; other roles cannot."
      onConfirm={async () => {
        try { const { data } = await api.patch('/users/bulk', { ids: users.map(u => u.id), role }); onDone(`${data.updated} user${data.updated === 1 ? '' : 's'} now ${ROLE_LABEL[role].toLowerCase()}`) }
        catch (e) { throw apiError(e, 'Could not change roles.') }
      }}>
      <div role="radiogroup" aria-label="Role" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        {ROLE_TILES.map(([v, l, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={role === v} className={`ds-tile${role === v ? ' on' : ''}`} onClick={() => setRole(v)}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{l}</span>
            <span style={{ fontSize: 11, color: 'var(--ds-text-3)', lineHeight: 1.3 }}>{hint}</span>
          </button>
        ))}
      </div>
      {owners.length > 0 && <p className="ds-caption" style={{ margin: '12px 0 0', color: 'var(--ds-warn-fg)' }}>The owner ({owners.map(o => o.email).join(', ')}) cannot be changed here. Deselect them first.</p>}
    </ChooseDialog>
  )
}
