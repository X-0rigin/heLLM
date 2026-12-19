import { useEffect, useState } from 'react'
import BrandMark from './ui/BrandMark'
import { NavLink, Link } from 'react-router-dom'
import api from '../lib/api'
import { useAuth } from '../lib/auth'
import { browserTimezone } from '../lib/time'
import StatusDot from './ui/StatusDot'
import UserProfileDropdown from './UserProfileDropdown'

const ICON = {
  overview:   <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  violations: <><path d="M12 4l9 16H3l9-16z" /><path d="M12 10v4M12 17.5v.5" /></>,
  rules:      <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z" />,
  llms:       <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  carry:      <path d="M4 8h14l-3-3M20 16H6l3 3" />,
  users:      <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6" /><path d="M16 4.5a3.5 3.5 0 010 7M21.5 20c0-3-2-5.2-4.8-5.8" /></>,
  groups:     <><rect x="3" y="4" width="8" height="8" rx="2" /><rect x="13" y="12" width="8" height="8" rx="2" /><path d="M13 8h4a2 2 0 012 2v2M11 16H7a2 2 0 01-2-2v-2" /></>,
  usage:      <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  contact:    <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>,
  settings:   <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></>,
}

function Icon({ name }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {ICON[name]}
    </svg>
  )
}

function Item({ to, icon, label, count }) {
  return (
    <NavLink to={to} className={({ isActive }) => `ds-nav${isActive ? ' active' : ''}`}>
      <Icon name={icon} />
      <span style={{ flex: 1 }}>{label}</span>
      {count > 0 && <span className="ds-nav-count" aria-label={`${count} open`}>{count}</span>}
    </NavLink>
  )
}

function Group({ label, children }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {label && <div className="ds-section-label" aria-hidden="true">{label}</div>}
      {children}
    </div>
  )
}

const REFRESH_MS = 60_000

export default function Sidebar() {
  const { user } = useAuth()
  const [openCount, setOpenCount] = useState(0)
  const [rules, setRules] = useState(null)
  const [openContacts, setOpenContacts] = useState(0)
  const isOwner = !!user?.is_platform_owner

  useEffect(() => {
    const load = () => {
      api.get('/violations/stats', { params: { tz: browserTimezone() } }).then(r => setOpenCount(r.data.open)).catch(() => {})
      api.get('/rules').then(r => setRules(r.data.rules.filter(x => x.enabled).length)).catch(() => {})
      if (isOwner) api.get('/owner/contact-messages').then(r => setOpenContacts(r.data.open)).catch(() => {})
    }
    load()
    const t = setInterval(load, REFRESH_MS)
    return () => clearInterval(t)
  }, [isOwner])

  return (
    <nav aria-label="Main" className="ds-sidebar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 6px' }}>
        <BrandMark variant="tile" size={32} />
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2, minWidth: 0 }}>
          <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.03em' }}>heLLM</span>
          <span style={{ fontSize: 11, color: 'var(--ds-text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {user?.org_name ? `${user.org_name} workspace` : 'Workspace'}
          </span>
        </div>
      </div>

      <Group>
        <Item to="/dashboard" icon="overview" label="Overview" />
        <Item to="/violations" icon="violations" label="Violations" count={openCount} />
      </Group>

      <Group label="Protection">
        <Item to="/rules" icon="rules" label="Rules" />
        <Item to="/llms" icon="llms" label="LLM control" />
        <Item to="/carry-access" icon="carry" label="Carry access" />
      </Group>

      <Group label="Directory">
        <Item to="/users" icon="users" label="Users" />
        <Item to="/groups" icon="groups" label="Groups" />
      </Group>

      {/* Platform owners only (PLATFORM_OWNER_EMAILS on the API). */}
      {isOwner && (
        <Group label="heLLM">
          <Item to="/owner/usage" icon="usage" label="Real installs" />
          <Item to="/owner/contact" icon="contact" label="Contact requests" count={openContacts} />
        </Group>
      )}

      <div style={{ flex: 1 }} />

      <Group>
        <Item to="/settings" icon="settings" label="Settings" />
      </Group>

      <div style={{ border: '1px solid var(--ds-border)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--ds-subtle)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 600 }}>
          <StatusDot status={rules === 0 ? 'watch' : 'ok'} />
          <span>Browser extension</span>
        </div>
        <div className="ds-caption">
          {rules === null ? 'Loading policy…'
            : rules === 0 ? 'No rules yet. The extension has nothing to enforce.'
            : `Enforcing ${rules} active rule${rules === 1 ? '' : 's'}.`}
        </div>
        <Link to="/rules" className="ds-link" style={{ fontSize: 12 }}>Manage rules</Link>
      </div>

      <UserProfileDropdown variant="sidebar" />
    </nav>
  )
}
