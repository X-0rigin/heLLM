import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import api from '../lib/api'
import { useAuth } from '../lib/auth'
import KpiCell from '../components/overview/KpiCell'

// Owner-only: real heLLM Guard installs across every organisation, from the
// extension's own registrations with the API (not Chrome Web Store counts),
// and team sign-ups with each workspace's account owner.
// The API answers 404 to anyone who is not a platform owner; this page only
// hides itself for a smoother experience.

const fmtDay = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

function InstallsChart({ daily }) {
  const H = 140
  const max = Math.max(2, ...daily.map(d => d.installs))
  const total = daily.reduce((n, d) => n + d.installs, 0)
  return (
    <figure style={{ margin: 0 }}>
      <div role="img" aria-label={`Installs per day, last ${daily.length} days: ${total} in total.`}
        style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: H, borderBottom: '1px solid var(--ds-hairline)' }}>
        {daily.map(d => (
          <div key={d.day} title={`${fmtDay(d.day)}: ${d.installs} install${d.installs === 1 ? '' : 's'}`}
            style={{ flex: 1, height: d.installs ? Math.max(4, Math.round((d.installs / max) * H)) : 2,
              background: d.installs ? 'var(--ds-accent)' : 'var(--ds-hairline)', borderRadius: '3px 3px 0 0' }} />
        ))}
      </div>
      <figcaption style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11, color: 'var(--ds-text-3)' }}>
        <span>{fmtDay(daily[0].day)}</span><span>{fmtDay(daily[daily.length - 1].day)}</span>
      </figcaption>
    </figure>
  )
}

function Card({ title, children }) {
  return (
    <section aria-label={title} className="ds-card" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 className="ds-card-title">{title}</h2>
      {children}
    </section>
  )
}

export default function Usage() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [signups, setSignups] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user?.is_platform_owner) return
    Promise.all([api.get('/owner/stats'), api.get('/owner/signups')])
      .then(([stats, s]) => { setData(stats.data); setSignups(s.data) })
      .catch(() => setError('Could not load usage figures.'))
  }, [user?.is_platform_owner])

  if (user && !user.is_platform_owner) return <Navigate to="/dashboard" replace />

  const t = data?.totals
  const recent = data ? [...data.daily].reverse().filter(d => d.installs || d.team_workspaces) : []

  return (
    <div className="ds-content">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Real installs</h1>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ds-text-3)' }}>
          Browsers that installed and ran heLLM Guard, across every organisation. Counted from the extension&rsquo;s
          own registrations, not Chrome Web Store figures. Visible only to platform owners.
        </p>
      </div>

      {error && <p role="alert" className="ds-caption" style={{ margin: 0 }}>{error}</p>}
      {!data && !error && <p className="ds-caption" style={{ margin: 0 }}>Loading…</p>}

      {data && (
        <>
          <section aria-label="Totals" className="ds-card ds-kpis">
            <KpiCell label="Installs" value={t.installs_total} caption={`${t.installs_30d} in the last 30 days`} />
            <KpiCell label="Active today" value={t.active_1d} caption="Extension checked in within 24 hours" />
            <KpiCell label="Active, 7 days" value={t.active_7d} caption={`${t.active_30d} in the last 30 days`} />
            <KpiCell label="Accounts" value={t.accounts} caption={`${t.team_workspaces} team workspaces`} />
          </section>

          <Card title={`Installs per day, last ${data.days} days (UTC)`}>
            <InstallsChart daily={data.daily} />
          </Card>

          {signups && (
            <Card title={`Sign-ups (${signups.signups.length}${signups.signups.length === signups.limit ? '+' : ''} team workspace${signups.signups.length === 1 ? '' : 's'})`}>
              {signups.signups.length === 0 ? <p className="ds-caption" style={{ margin: 0 }}>No team workspaces yet.</p> : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ color: 'var(--ds-text-3)', textAlign: 'left' }}>
                        <th scope="col" style={{ fontWeight: 500, padding: '6px 12px 6px 0' }}>Workspace</th>
                        <th scope="col" style={{ fontWeight: 500, padding: '6px 12px 6px 0' }}>Account owner</th>
                        <th scope="col" style={{ fontWeight: 500, padding: '6px 12px 6px 0' }}>Signed up</th>
                        <th scope="col" style={{ fontWeight: 500, padding: '6px 0', textAlign: 'right' }}>Members</th>
                        <th scope="col" style={{ fontWeight: 500, padding: '6px 0', textAlign: 'right' }}>Active browsers, 30 days</th>
                      </tr>
                    </thead>
                    <tbody>
                      {signups.signups.map(w => (
                        <tr key={w.id} style={{ borderTop: '1px solid var(--ds-hairline)' }}>
                          <td style={{ padding: '8px 12px 8px 0', fontWeight: 500 }}>{w.name}</td>
                          <td style={{ padding: '8px 12px 8px 0' }}>
                            {w.owner_email ? (
                              <span style={{ display: 'flex', flexDirection: 'column' }}>
                                {w.owner_name && <span>{w.owner_name}</span>}
                                <a className="ds-link" href={`mailto:${w.owner_email}`}>{w.owner_email}</a>
                              </span>
                            ) : <span className="ds-caption">No owner</span>}
                          </td>
                          <td style={{ padding: '8px 12px 8px 0' }}>{new Date(w.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                          <td className="ds-num" style={{ padding: '8px 0', textAlign: 'right' }}>{w.members}</td>
                          <td className="ds-num" style={{ padding: '8px 0', textAlign: 'right' }}>{w.active_browsers_30d}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <Card title="Days with activity">
              {recent.length === 0 ? <p className="ds-caption" style={{ margin: 0 }}>No installs or sign-ups in this period.</p> : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ color: 'var(--ds-text-3)', textAlign: 'left' }}>
                      <th scope="col" style={{ fontWeight: 500, padding: '6px 0' }}>Day</th>
                      <th scope="col" style={{ fontWeight: 500, padding: '6px 0', textAlign: 'right' }}>Installs</th>
                      <th scope="col" style={{ fontWeight: 500, padding: '6px 0', textAlign: 'right' }}>New team workspaces</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map(d => (
                      <tr key={d.day} style={{ borderTop: '1px solid var(--ds-hairline)' }}>
                        <td style={{ padding: '8px 0' }}>{fmtDay(d.day)}</td>
                        <td className="ds-num" style={{ padding: '8px 0', textAlign: 'right' }}>{d.installs}</td>
                        <td className="ds-num" style={{ padding: '8px 0', textAlign: 'right' }}>{d.team_workspaces}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card title="Versions in use, last 30 days">
              {data.versions.length === 0 ? <p className="ds-caption" style={{ margin: 0 }}>No active browsers.</p> : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ color: 'var(--ds-text-3)', textAlign: 'left' }}>
                      <th scope="col" style={{ fontWeight: 500, padding: '6px 0' }}>Version</th>
                      <th scope="col" style={{ fontWeight: 500, padding: '6px 0', textAlign: 'right' }}>Browsers</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.versions.map(v => (
                      <tr key={v.version} style={{ borderTop: '1px solid var(--ds-hairline)' }}>
                        <td style={{ padding: '8px 0' }}>{v.version}</td>
                        <td className="ds-num" style={{ padding: '8px 0', textAlign: 'right' }}>{v.browsers}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <p className="ds-caption" style={{ margin: 0 }}>
            Includes your own test browsers. Each install registers once per browser; reinstalling in a new
            browser profile counts again. Anonymous installs have no email; only workspace account owners are listed.
          </p>
        </>
      )}
    </div>
  )
}
