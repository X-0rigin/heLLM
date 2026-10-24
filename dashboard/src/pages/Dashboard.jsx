import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, Label,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList,
} from 'recharts'
import { AlertTriangle, Shield, Activity, TrendingUp, ChevronRight } from 'lucide-react'
import api from '../lib/api'
import { useTheme } from '../lib/theme'
import Badge from '../components/Badge'
import ViolationDetailModal from '../components/ViolationDetailModal'
import { LLM_DOMAINS, SeverityDot, TypeBadge, getFriendlyKeyword } from '../lib/violationUtils'

// ── Constants ─────────────────────────────────────────────────────────────────

const PIE_COLORS = ['#16a34a', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#94a3b8']

const ACTION_COLORS = {
  hard_block: '#dc2626',
  warn:       '#d97706',
  silent_log: '#2563eb',
  redact:     '#0d9488',
}

const ACTION_SEVERITY = { hard_block: 4, warn: 3, redact: 2, silent_log: 1 }

// ── Helpers ────────────────────────────────────────────────────────────────────

function timeAgo(ts) {
  const s = Math.floor((Date.now() - new Date(ts)) / 1000)
  if (s < 60)    return `${s}s ago`
  if (s < 3600)  return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

function computeScore({ total_all, total_hard_block, total_rules, week, prev_week, critical_today }) {
  let score = 50
  if (total_rules >= 8)  score += 20
  if (total_rules === 0) score -= 10
  const blockPct = total_all > 0 ? total_hard_block / total_all : 0
  if (blockPct >= 0.5) score += 15
  const trendStable = prev_week === 0 ? week === 0 : week <= prev_week
  if (trendStable) score += 15
  if (critical_today > 5) score -= 20
  return Math.min(100, Math.max(0, score))
}

function scoreColor(s) {
  return s <= 40 ? '#dc2626' : s <= 70 ? '#d97706' : '#16a34a'
}

function scoreInterpretation(s) {
  if (s <= 40) return 'At Risk — Immediate action recommended'
  if (s <= 70) return 'Moderate — Some gaps remain in your security coverage'
  return 'Strong — Your policies are actively protecting your organisation'
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function TrendBadge({ current, previous, periodLabel }) {
  if (previous === undefined || previous === null) return null
  if (previous === 0 && current === 0) {
    return <span className="stat-card-trend-flat">→ No activity</span>
  }
  if (previous === 0 && current > 0) {
    return <span className="stat-card-trend-up">↑ New activity vs {periodLabel}</span>
  }
  const pct = Math.round(Math.abs((current - previous) / previous) * 100)
  if (current < previous) {
    return <span className="stat-card-trend-down">↓ {pct}% vs {periodLabel}</span>
  }
  if (current === previous) {
    return <span className="stat-card-trend-flat">→ Stable vs {periodLabel}</span>
  }
  return <span className="stat-card-trend-up">↑ {pct}% vs {periodLabel}</span>
}

function StatCard({ label, value, icon: Icon, colorVariant, iconBg, iconColor, trend }) {
  return (
    <div className={`stat-card stat-card-${colorVariant}`}>
      <div className="stat-card-header">
        <p className="stat-card-label">{label}</p>
        <div className="stat-card-icon" style={{ background: iconBg }}>
          <Icon size={14} style={{ color: iconColor }} />
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <p className="stat-card-value">{value ?? '—'}</p>
        <div className="stat-card-trend">{trend}</div>
      </div>
    </div>
  )
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div style={{
      background: '#ffffff',
      border: '1px solid #e5e7eb',
      borderRadius: 8,
      padding: '8px 12px',
      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
    }}>
      {label && <p style={{ color: '#9ca3af', fontSize: 11, marginBottom: 4, fontFamily: 'JetBrains Mono, monospace' }}>{label}</p>}
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color || p.fill || '#111827', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}>
          {p.name || p.dataKey}:{' '}
          <span style={{ fontWeight: 600, color: '#111827' }}>{p.value}</span>
        </p>
      ))}
    </div>
  )
}

function SecurityGauge({ score }) {
  const r = 70, cx = 100, cy = 92
  const totalLen = Math.PI * r
  const progress = (score / 100) * totalLen
  const color    = scoreColor(score)
  return (
    <svg viewBox="0 0 200 100" style={{ width: '100%', maxWidth: 220 }}>
      {/* Background track */}
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none" stroke="#f3f4f6" strokeWidth={10} strokeLinecap="round"
      />
      {/* Filled arc */}
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none" stroke={color} strokeWidth={10} strokeLinecap="round"
        strokeDasharray={`${progress} ${totalLen}`}
      />
      <text x={cx} y={cy - 16} textAnchor="middle"
        fill="#111827" fontSize={34} fontWeight={700} fontFamily="Inter, sans-serif">
        {score}
      </text>
      <text x={cx} y={cy + 2} textAnchor="middle" fill="#9ca3af" fontSize={10}>
        / 100
      </text>
    </svg>
  )
}

// ── Top Offenders widget ───────────────────────────────────────────────────────

const ROLE_COLOR = { admin: '#16a34a', manager: '#2563eb', employee: '#6b7280' }

function violationBadgeStyle(count) {
  if (count === 0)   return { bg: '#f3f4f6', color: '#6b7280' }
  if (count <= 5)    return { bg: '#fffbeb', color: '#d97706' }
  if (count <= 10)   return { bg: '#fff7ed', color: '#ea580c' }
  return               { bg: '#fef2f2', color: '#dc2626' }
}

function userInitials(name, email) {
  const src = name || email || '?'
  const parts = src.trim().split(/\s+/)
  return parts.length === 1
    ? parts[0][0].toUpperCase()
    : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function TopOffenders({ navigate }) {
  const [users,   setUsers]   = useState(null)  // null = loading
  const [failed,  setFailed]  = useState(false)

  useEffect(() => {
    api.get('/users?limit=100')
      .then(({ data }) => {
        const list = (data.users || data || [])
          .filter(u => u.status !== 'inactive')
          .sort((a, b) => (b.violation_count || 0) - (a.violation_count || 0))
          .slice(0, 5)
        setUsers(list)
      })
      .catch(() => setFailed(true))
  }, [])

  const topUsers = users ?? []
  const loading  = users === null && !failed

  return (
    <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 }}>
        <div>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', margin: 0 }}>Top Offenders</p>
          <p style={{ fontSize: 11, color: '#9ca3af', margin: '2px 0 0', fontFamily: 'Inter, sans-serif' }}>
            Users with most violations
          </p>
        </div>
        <button
          onClick={() => navigate('/users')}
          style={{
            display: 'flex', alignItems: 'center', gap: 2,
            fontSize: 12, color: '#9ca3af', background: 'none',
            border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0,
          }}
          onMouseEnter={e => e.currentTarget.style.color = '#374151'}
          onMouseLeave={e => e.currentTarget.style.color = '#9ca3af'}
        >
          View All <ChevronRight size={12} />
        </button>
      </div>

      {/* Body */}
      <div style={{ flex: 1 }}>
        {loading && (
          // Skeleton rows
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 0',
              borderBottom: i < 4 ? '1px solid #f3f4f6' : 'none',
            }}>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#f3f4f6', flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ height: 10, width: '55%', background: '#f3f4f6', borderRadius: 4 }} />
                <div style={{ height: 8,  width: '40%', background: '#f3f4f6', borderRadius: 4 }} />
              </div>
              <div style={{ width: 36, height: 20, background: '#f3f4f6', borderRadius: 99 }} />
            </div>
          ))
        )}

        {!loading && failed && (
          <p style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', padding: '24px 0' }}>
            Failed to load users
          </p>
        )}

        {!loading && !failed && topUsers.length === 0 && (
          <p style={{ fontSize: 12, color: '#9ca3af', textAlign: 'center', padding: '24px 0' }}>
            No violations recorded yet
          </p>
        )}

        {!loading && !failed && topUsers.map((u, i) => {
          const color  = ROLE_COLOR[u.role] || '#6b7280'
          const count  = u.violation_count || 0
          const badge  = violationBadgeStyle(count)
          const isLast = i === topUsers.length - 1
          return (
            <div
              key={u.id}
              onClick={() => navigate(`/users/${u.id}`)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '10px 8px', cursor: 'pointer', borderRadius: 8,
                borderBottom: isLast ? 'none' : '1px solid #f3f4f6',
                margin: '0 -8px',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#f9fafb'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              {/* Avatar */}
              <div style={{
                width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
                background: color + '20', color,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 11, fontWeight: 700, fontFamily: 'Inter, sans-serif',
              }}>
                {userInitials(u.name, u.email)}
              </div>

              {/* Name + email */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{
                  margin: 0, fontSize: 13, fontWeight: 600, color: '#111827',
                  fontFamily: 'Inter, sans-serif',
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>
                  {u.name || u.email}
                </p>
                {u.name && (
                  <p style={{
                    margin: 0, fontSize: 11, color: '#9ca3af',
                    fontFamily: 'Inter, sans-serif',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>
                    {u.email}
                  </p>
                )}
              </div>

              {/* Violation count badge */}
              <span style={{
                flexShrink: 0,
                padding: '2px 9px', borderRadius: 99,
                fontSize: 11, fontWeight: 700,
                background: badge.bg, color: badge.color,
                fontFamily: 'JetBrains Mono, monospace',
              }}>
                {count}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(true)
  const [detail,  setDetail]  = useState(null)
  useTheme()
  const navigate = useNavigate()

  useEffect(() => {
    api.get('/dashboard')
      .then(r => setData(r.data))
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <div style={{ fontSize: 13, color: '#9ca3af', fontFamily: 'JetBrains Mono, monospace' }}
           className="animate-pulse">Loading…</div>
    </div>
  )
  if (!data) return (
    <div className="flex items-center justify-center h-full">
      <div style={{ fontSize: 13, color: '#6b7280' }}>Failed to load dashboard data.</div>
    </div>
  )

  const { stats, violations_over_time, top_keywords, llm_breakdown, recent_violations } = data
  const score    = computeScore(stats)
  const scoreClr = scoreColor(score)
  const totalLLM = llm_breakdown.reduce((a, d) => a + d.count, 0)

  // Group by friendly name, sum counts, track most-severe action
  const chartKeywords = Object.values(
    top_keywords.reduce((acc, row) => {
      const name = getFriendlyKeyword(row.keyword)
      if (!acc[name]) {
        acc[name] = { keyword: name, count: Number(row.count), action: row.action }
      } else {
        acc[name].count += Number(row.count)
        // Keep most severe action
        if ((ACTION_SEVERITY[row.action] || 0) > (ACTION_SEVERITY[acc[name].action] || 0)) {
          acc[name].action = row.action
        }
      }
      return acc
    }, {})
  ).sort((a, b) => b.count - a.count).slice(0, 7)

  const axisProps = {
    stroke: '#e5e7eb',
    tick: { fill: '#9ca3af', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' },
    tickLine: false,
  }

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 24 }} className="animate-fade-in">

      {/* Active Rules pill */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '6px 12px', borderRadius: 8,
          background: '#f0fdf4', border: '1px solid #bbf7d0',
        }}>
          <Shield size={12} style={{ color: '#16a34a' }} />
          <span style={{ fontSize: 12, color: '#166534', fontFamily: 'JetBrains Mono, monospace' }}>
            {stats.total_rules} active rule{stats.total_rules !== 1 ? 's' : ''}
          </span>
        </div>
      </div>

      {/* Stat cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        <StatCard
          label="Violations Today" value={stats.today}
          icon={AlertTriangle} colorVariant="danger"
          iconBg="rgba(220,38,38,0.08)" iconColor="#dc2626"
          trend={<TrendBadge current={stats.today} previous={stats.yesterday} periodLabel="yesterday" />}
        />
        <StatCard
          label="This Week" value={stats.week}
          icon={TrendingUp} colorVariant="warning"
          iconBg="rgba(217,119,6,0.08)" iconColor="#d97706"
          trend={<TrendBadge current={stats.week} previous={stats.prev_week} periodLabel="last week" />}
        />
        <StatCard
          label="This Month" value={stats.month}
          icon={Activity} colorVariant="blue"
          iconBg="rgba(37,99,235,0.08)" iconColor="#2563eb"
          trend={<TrendBadge current={stats.month} previous={stats.prev_month} periodLabel="last month" />}
        />
        <StatCard
          label="Critical Today" value={stats.critical_today}
          icon={Shield} colorVariant="danger"
          iconBg="rgba(220,38,38,0.08)" iconColor="#dc2626"
          trend={
            stats.critical_today > 0
              ? <span className="stat-card-trend-up">↑ Hard blocks in last 24h</span>
              : <span className="stat-card-trend-down">✓ No hard blocks today</span>
          }
        />
      </div>

      {/* Security Score */}
      <div className="card" style={{ padding: '20px 24px' }}>
        <p style={{
          fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em',
          fontWeight: 600, color: '#6b7280', marginBottom: 16,
        }}>
          Security Posture Score
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 32 }}>
          <div style={{ width: 220, flexShrink: 0 }}>
            <SecurityGauge score={score} />
          </div>
          <div style={{ flex: 1 }}>
            <p style={{ fontSize: 14, fontWeight: 600, color: scoreClr, marginBottom: 16 }}>
              {scoreInterpretation(score)}
            </p>
            <p style={{ fontSize: 12, color: '#9ca3af', marginBottom: 16 }}>
              Based on active rules and violation trends
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
              {(() => {
                const { week, prev_week, total_all, total_hard_block, total_rules } = stats
                const blockPctDisplay = total_all > 0
                  ? Math.round(total_hard_block / total_all * 100)
                  : 100

                let trendLabel, trendColor
                if (week === prev_week || (prev_week === 0 && week === 0)) {
                  trendLabel = '→ Stable'; trendColor = '#6b7280'
                } else if (week < prev_week) {
                  trendLabel = '↓ Falling'; trendColor = '#16a34a'
                } else {
                  trendLabel = '↑ Rising';  trendColor = '#dc2626'
                }

                return [
                  ['Block Coverage', `${blockPctDisplay}%`,  'of violations hard-blocked', '#111827'],
                  ['Active Rules',   total_rules,             'protection rules deployed',  '#111827'],
                  ['Weekly Trend',   trendLabel,              'violation trend this week',  trendColor],
                ].map(([label, val, sub, valColor]) => (
                  <div key={label} style={{ padding: '12px 16px', background: '#f9fafb', borderRadius: 8 }}>
                    <p style={{
                      fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em',
                      fontWeight: 500, color: '#9ca3af', marginBottom: 4,
                    }}>{label}</p>
                    <p style={{
                      fontSize: 18, fontWeight: 700, color: valColor, lineHeight: 1,
                      fontFamily: 'Inter, sans-serif',
                    }}>{val}</p>
                    <p style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{sub}</p>
                  </div>
                ))
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Charts row 1: Area + Donut */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 16 }}>

        {/* Area chart — violations over time */}
        <div className="card" style={{ padding: '20px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <p style={{ fontSize: 14, fontWeight: 600, color: '#111827' }}>Violation Trends</p>
            <button
              onClick={() => navigate('/violations')}
              style={{
                display: 'flex', alignItems: 'center', gap: 2,
                fontSize: 12, color: '#9ca3af', background: 'none',
                border: 'none', cursor: 'pointer', padding: 0,
              }}
              onMouseEnter={e => e.currentTarget.style.color = '#374151'}
              onMouseLeave={e => e.currentTarget.style.color = '#9ca3af'}
            >
              View All <ChevronRight size={12} />
            </button>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={violations_over_time}>
              <defs>
                <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor="#16a34a" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#16a34a" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
              <XAxis dataKey="date" {...axisProps} />
              <YAxis allowDecimals={false} {...axisProps} axisLine={false} />
              <Tooltip content={<ChartTooltip />} />
              <Area
                type="monotone" dataKey="count" name="violations"
                stroke="#16a34a" strokeWidth={2} fill="url(#areaGrad)"
                dot={false}
                activeDot={{ r: 4, fill: '#16a34a', stroke: '#ffffff', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Donut chart — LLM breakdown */}
        <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', marginBottom: 8 }}>LLM Breakdown</p>
          <ResponsiveContainer width="100%" height={170}>
            <PieChart>
              <Pie
                data={llm_breakdown.length ? llm_breakdown : [{ llm: 'None', count: 1 }]}
                dataKey="count" nameKey="llm"
                cx="50%" cy="50%"
                outerRadius={72} innerRadius={50}
                paddingAngle={3}
              >
                {(llm_breakdown.length ? llm_breakdown : [{}]).map((_, i) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
                <Label
                  content={({ viewBox: { cx, cy } }) => (
                    <g>
                      <text x={cx} y={cy - 7} textAnchor="middle" dominantBaseline="middle"
                        fill="#111827" fontSize={20} fontWeight={700} fontFamily="Inter, sans-serif">
                        {totalLLM}
                      </text>
                      <text x={cx} y={cy + 12} textAnchor="middle" dominantBaseline="middle"
                        fill="#9ca3af" fontSize={10}>
                        total
                      </text>
                    </g>
                  )}
                />
              </Pie>
              <Tooltip content={<ChartTooltip />} />
            </PieChart>
          </ResponsiveContainer>

          {/* Legend with favicons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            {llm_breakdown.map((d, i) => (
              <div key={d.llm} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <span style={{
                  width: 8, height: 8, borderRadius: 2, flexShrink: 0,
                  background: PIE_COLORS[i % PIE_COLORS.length],
                }} />
                {LLM_DOMAINS[d.llm] && (
                  <img
                    src={`https://www.google.com/s2/favicons?domain=${LLM_DOMAINS[d.llm]}&sz=16`}
                    width={12} height={12} alt=""
                    style={{ borderRadius: 2, flexShrink: 0 }}
                    onError={e => { e.currentTarget.style.display = 'none' }}
                  />
                )}
                <span style={{ fontSize: 12, color: '#374151', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {d.llm}
                </span>
                <span style={{ fontSize: 11, color: '#6b7280', flexShrink: 0, fontFamily: 'JetBrains Mono, monospace' }}>
                  {d.count}
                </span>
                <span style={{ fontSize: 11, color: '#9ca3af', flexShrink: 0, minWidth: 32, textAlign: 'right', fontFamily: 'JetBrains Mono, monospace' }}>
                  {totalLLM > 0 ? Math.round(d.count / totalLLM * 100) : 0}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Charts row 2: Bar + Recent violations + Top Offenders */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>

        {/* Bar chart — top keywords */}
        <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', marginBottom: 16 }}>Top Keywords</p>
          <div style={{ flex: 1 }}>
            <ResponsiveContainer width="100%" height={Math.max(180, chartKeywords.length * 56 + 40)}>
              <BarChart data={chartKeywords} layout="vertical" margin={{ top: 5, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" horizontal={false} />
                <XAxis type="number" allowDecimals={false} {...axisProps} axisLine={false} />
                <YAxis
                  type="category" dataKey="keyword" {...axisProps} axisLine={false}
                  tick={{ fill: '#374151', fontSize: 13, fontFamily: 'Inter, sans-serif' }}
                  width={115}
                />
                <Tooltip content={<ChartTooltip />} />
                <Bar dataKey="count" barSize={20} radius={[0, 4, 4, 0]}>
                  {chartKeywords.map((entry, i) => (
                    <Cell key={i} fill={ACTION_COLORS[entry.action] || '#6b7280'} />
                  ))}
                  <LabelList
                    dataKey="count" position="right"
                    style={{ fill: '#9ca3af', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <button
            onClick={() => navigate('/rules')}
            style={{
              display: 'flex', alignItems: 'center', gap: 4,
              fontSize: 12, color: '#16a34a', background: 'none',
              border: 'none', cursor: 'pointer', padding: '8px 0 0',
              fontWeight: 500, alignSelf: 'flex-end',
            }}
            onMouseEnter={e => e.currentTarget.style.color = '#15803d'}
            onMouseLeave={e => e.currentTarget.style.color = '#16a34a'}
          >
            View All Rules <ChevronRight size={12} />
          </button>
        </div>

        {/* Recent violations feed */}
        <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column' }}>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', marginBottom: 16 }}>Recent Violations</p>
          <div style={{ flex: 1 }}>
            {recent_violations.slice(0, 5).map(v => (
              <div
                key={v.id}
                onClick={() => setDetail(v)}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 8px', cursor: 'pointer', borderRadius: 8,
                  borderBottom: '1px solid #f3f4f6', transition: 'background 0.15s',
                  margin: '0 -8px',
                }}
                onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <div style={{ minWidth: 0, display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <SeverityDot action={v.action} size={7} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <p style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, fontWeight: 600, color: '#111827' }}>
                        {getFriendlyKeyword(v.keyword)}
                      </p>
                      <TypeBadge type={v.rule_type} />
                    </div>
                    <p style={{ fontSize: 11, color: '#d1d5db', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}>
                      {v.url || '—'}
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 12 }}>
                  <Badge value={v.action} />
                  <span style={{ fontSize: 10, color: '#9ca3af', fontFamily: 'JetBrains Mono, monospace' }}>
                    {timeAgo(v.created_at)}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <button
            onClick={() => navigate('/violations')}
            style={{
              display: 'flex', alignItems: 'center', gap: 4,
              fontSize: 12, color: '#16a34a', background: 'none',
              border: 'none', cursor: 'pointer', padding: '8px 0 0',
              fontWeight: 500, alignSelf: 'flex-end',
            }}
            onMouseEnter={e => e.currentTarget.style.color = '#15803d'}
            onMouseLeave={e => e.currentTarget.style.color = '#16a34a'}
          >
            View All Violations <ChevronRight size={12} />
          </button>
        </div>

        <TopOffenders navigate={navigate} />
      </div>

      {detail && <ViolationDetailModal v={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}
