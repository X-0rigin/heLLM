import { useState } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import { useTheme } from '../lib/theme'
import { Lock, ArrowLeft, Sun, Moon, CheckCircle, AlertCircle } from 'lucide-react'
import api from '../lib/api'

function strengthScore(pw) {
  let score = 0
  if (pw.length >= 8)  score++
  if (pw.length >= 12) score++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++
  if (/\d/.test(pw))   score++
  if (/[^a-zA-Z0-9]/.test(pw)) score++
  return score // 0–5
}

const STRENGTH = [
  { label: 'Too short', color: '#ef4444' },
  { label: 'Weak',      color: '#ef4444' },
  { label: 'Fair',      color: '#f59e0b' },
  { label: 'Good',      color: '#f59e0b' },
  { label: 'Strong',    color: '#16a34a' },
  { label: 'Very strong', color: '#16a34a' },
]

export default function ResetPassword() {
  const { isDark, toggle } = useTheme()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token')

  const [password, setPassword] = useState('')
  const [confirm, setConfirm]   = useState('')
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const [done, setDone]         = useState(false)

  const score = strengthScore(password)
  const s = STRENGTH[score]

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError('Password must be at least 8 characters')
    if (password !== confirm) return setError('Passwords do not match')

    setLoading(true)
    try {
      await api.post('/auth/reset-password', { token, newPassword: password })
      setDone(true)
      setTimeout(() => navigate('/login'), 3000)
    } catch (err) {
      setError(err.response?.data?.error || 'Reset failed. The link may have expired.')
    } finally {
      setLoading(false)
    }
  }

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)' }}>
        <div className="card p-6 max-w-sm w-full text-center space-y-4">
          <AlertCircle size={28} style={{ color: '#ef4444', margin: '0 auto' }} />
          <h2 className="font-semibold text-sm" style={{ color: 'var(--t1)' }}>Invalid Reset Link</h2>
          <p className="text-xs" style={{ color: 'var(--t3)' }}>This link is missing or malformed.</p>
          <Link to="/forgot-password" className="text-xs font-medium" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
            Request a new link
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center relative overflow-hidden"
      style={{ background: 'var(--bg)' }}
    >
      <button onClick={toggle}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center z-10 transition-all duration-200 hover:scale-105"
        style={{ background: 'var(--bg-input)', border: '1px solid var(--border-input)', color: 'var(--accent)' }}>
        {isDark ? <Sun size={14} /> : <Moon size={14} />}
      </button>

      <div className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: 'var(--accent-muted)' }} />

      <div className="relative w-full max-w-sm px-4 animate-slide-up">
        <div className="text-center mb-8">
          <img src="/hellm-logo.svg" alt="heLLM" className="mx-auto mb-3"
            style={{ height: 72, width: 'auto', objectFit: 'contain' }} />
          <p className="text-sm mt-1" style={{ color: 'var(--t3)' }}>Security Console</p>
        </div>

        <div className="card p-6">
          {done ? (
            <div className="space-y-4 text-center">
              <div className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center"
                style={{ background: 'rgba(22,163,74,0.08)', border: '1px solid rgba(22,163,74,0.15)' }}>
                <CheckCircle size={24} style={{ color: '#16a34a' }} />
              </div>
              <h2 className="font-semibold text-sm" style={{ color: 'var(--t1)' }}>Password updated</h2>
              <p className="text-xs" style={{ color: 'var(--t3)' }}>
                Redirecting to sign in…
              </p>
            </div>
          ) : (
            <>
              <h2 className="font-semibold text-sm mb-1" style={{ color: 'var(--t1)' }}>Set a new password</h2>
              <p className="text-xs mb-5" style={{ color: 'var(--t4)' }}>
                Choose a strong password for your account.
              </p>

              {error && (
                <div className="flex items-center gap-2 p-3 rounded-lg text-xs mb-4"
                  style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)', color: '#ef4444' }}>
                  <AlertCircle size={13} style={{ flexShrink: 0 }} />
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider mb-1.5" style={{ color: 'var(--t4)' }}>
                    New Password
                  </label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--t4)' }} />
                    <input
                      type="password" required autoFocus
                      value={password} onChange={e => setPassword(e.target.value)}
                      className="field-input with-icon"
                      placeholder="Min. 8 characters"
                    />
                  </div>
                  {password.length > 0 && (
                    <div className="mt-2">
                      <div className="flex gap-1 mb-1">
                        {[0, 1, 2, 3, 4].map(i => (
                          <div key={i} style={{
                            flex: 1, height: 3, borderRadius: 2,
                            background: i < score ? s.color : 'var(--border-input)',
                            transition: 'background 0.2s',
                          }} />
                        ))}
                      </div>
                      <p className="text-[10px] font-medium" style={{ color: s.color }}>{s.label}</p>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider mb-1.5" style={{ color: 'var(--t4)' }}>
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--t4)' }} />
                    <input
                      type="password" required
                      value={confirm} onChange={e => setConfirm(e.target.value)}
                      className="field-input with-icon"
                      placeholder="Re-enter password"
                    />
                  </div>
                  {confirm.length > 0 && password !== confirm && (
                    <p className="text-[10px] mt-1 font-medium" style={{ color: '#ef4444' }}>Passwords do not match</p>
                  )}
                </div>

                <button type="submit" disabled={loading || password.length < 8 || password !== confirm}
                  className="w-full py-2.5 rounded-lg font-semibold text-sm active:scale-[0.99] transition-all glow-accent disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
                  onMouseEnter={e => !loading && (e.currentTarget.style.background = 'var(--accent-hover)')}
                  onMouseLeave={e => e.currentTarget.style.background = 'var(--accent)'}>
                  {loading ? 'Updating…' : 'Reset Password'}
                </button>
              </form>

              <div className="text-center mt-4">
                <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                  <ArrowLeft size={12} /> Back to sign in
                </Link>
              </div>
            </>
          )}
        </div>

        <p className="text-center text-xs mt-6" style={{ color: 'var(--t5)' }}>
          heLLM v2.0 · Enterprise LLM Governance
        </p>
      </div>
    </div>
  )
}
