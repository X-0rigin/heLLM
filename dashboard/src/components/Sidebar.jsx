import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Shield, Bot, Users, UsersRound, AlertTriangle,
  ArrowLeftRight, Settings,
} from 'lucide-react'

const NAV = [
  { to: '/dashboard',  label: 'Dashboard',  icon: LayoutDashboard },
  { to: '/rules',      label: 'Rules',       icon: Shield },
  { to: '/llms',       label: 'LLM Control', icon: Bot },
  { to: '/users',      label: 'Users',       icon: Users },
  { to: '/groups',     label: 'Groups',      icon: UsersRound },
  { to: '/violations', label: 'Violations',  icon: AlertTriangle },
  { to: '/carry-access', label: 'Carry access', icon: ArrowLeftRight },
  { to: '/settings',   label: 'Settings',    icon: Settings },
]

export default function Sidebar() {
  return (
    <aside style={{
      width: 240,
      minWidth: 240,
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      background: 'var(--sidebar-bg)',
      borderRight: '1px solid var(--sidebar-border)',
    }}>

      {/* Logo */}
      <div style={{
        height: 72,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '0 16px',
        borderBottom: '1px solid var(--sidebar-border)',
        flexShrink: 0,
      }}>
        {/* hellm-logo.svg is a 1024×1024 canvas with the mark in a sub-region
            (x 240–850, y 340–677). Crop to the mark with a viewBox instead of
            scaling the padded canvas past the header height. */}
        <svg viewBox="240 340 610 337" width={66} height={36} role="img" aria-label="heLLM">
          <image href="/hellm-logo.svg" x="0" y="0" width="1024" height="1024" />
        </svg>
      </div>

      {/* Nav */}
      <nav style={{ flex: 1, padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
          >
            {({ isActive }) => (
              <>
                <Icon
                  size={15}
                  className="nav-icon"
                  style={isActive ? { color: '#16a34a' } : undefined}
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

    </aside>
  )
}
