import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useTheme } from '../lib/theme'
import { Lock, Mail, AlertCircle, Sun, Moon, Shield } from 'lucide-react'

export default function Login() {
  const { login }       = useAuth()
  const { isDark, toggle } = useTheme()
  const navigate        = useNavigate()
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState(null) // null | { title, message, blocked }
  const [loading, setLoading]   = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await login(email, password)
      navigate('/dashboard')
    } catch (err) {
      if (err.response?.status === 403) {
        setError({
          title: 'Extension Only Account',
          message: err.response.data.message || 'This account does not have Console access.',
          blocked: true,
        })
      } else {
        const msg = err.response?.data?.error || err.response?.data?.message
        setError({
          title: 'Invalid Credentials',
          message: msg || 'Please check your email and password.',
          blocked: false,
        })
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center relative overflow-hidden"
      style={{ background: 'var(--bg)' }}
    >
      {/* Theme toggle — top right */}
      <button
        onClick={toggle}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center z-10
                   transition-all duration-200 hover:scale-105"
        style={{
          background: 'var(--bg-input)',
          border:     '1px solid var(--border-input)',
          color:      'var(--accent)',
        }}
      >
        {isDark ? <Sun size={14} /> : <Moon size={14} />}
      </button>

      {/* Background glow orbs */}
      <div
        className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: 'var(--accent-muted)' }}
      />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
           style={{ background: isDark ? 'rgba(0,255,136,0.04)' : 'rgba(0,150,255,0.04)' }} />

      {/* Grid overlay */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(var(--accent) 1px, transparent 1px),
                            linear-gradient(90deg, var(--accent) 1px, transparent 1px)`,
          backgroundSize: '40px 40px',
          opacity: 0.025,
        }}
      />

      <div className="relative w-full max-w-sm px-4 animate-slide-up">
        {/* Logo */}
        <div className="text-center mb-8">
          <img
            src="/hellm-logo.svg"
            alt="heLLM"
            className="mx-auto mb-3"
            style={{ height: 72, width: 'auto', objectFit: 'contain' }}
          />
          <p className="text-sm mt-1" style={{ color: 'var(--t3)' }}>Security Console</p>
        </div>

        {/* 403 Blocked Card */}
        {error?.blocked ? (
          <div className="card p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.15)' }}>
                <Shield size={20} style={{ color: '#ef4444' }} />
              </div>
              <div>
                <h2 className="font-semibold text-sm" style={{ color: 'var(--t1)' }}>{error.title}</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--t4)' }}>Console access restricted</p>
              </div>
            </div>

            <p className="text-sm" style={{ color: 'var(--t3)', lineHeight: 1.6 }}>
              {error.message}
            </p>

            <div style={{ padding: '12px 14px', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-input)' }}>
              <p className="text-xs font-semibold mb-2" style={{ color: 'var(--t3)' }}>Don't have the extension?</p>
              <a href="https://chrome.google.com/webstore"
                target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-xs font-semibold rounded-lg transition-all"
                style={{ padding: '8px 16px', background: 'var(--accent)', color: 'var(--on-accent)', textDecoration: 'none' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--accent-hover)'}
                onMouseLeave={e => e.currentTarget.style.background = 'var(--accent)'}
              >
                Install heLLM Guard
              </a>
            </div>

            <p className="text-xs" style={{ color: 'var(--t5)' }}>
              Need console access? Contact your administrator.
            </p>

            <button
              onClick={() => setError(null)}
              className="w-full py-2 rounded-lg text-xs font-medium transition-all"
              style={{ border: '1px solid var(--border-input)', background: 'transparent', color: 'var(--t3)', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-border)'}
              onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-input)'}
            >
              Try a different account
            </button>
          </div>
        ) : (
          /* Normal Login Card */
          <div className="card p-6">
            <h2 className="font-semibold text-sm mb-5" style={{ color: 'var(--t1)' }}>
              Sign in to your workspace
            </h2>

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-lg text-sm mb-4"
                style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)', color: '#ef4444' }}>
                <AlertCircle size={14} />
                {error.message}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider mb-1.5"
                       style={{ color: 'var(--t4)' }}>
                  Email
                </label>
                <div className="relative">
                  <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2"
                        style={{ color: 'var(--t4)' }} />
                  <input
                    type="email" required
                    value={email} onChange={e => setEmail(e.target.value)}
                    className="field-input with-icon"
                    placeholder="you@company.com"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider mb-1.5"
                       style={{ color: 'var(--t4)' }}>
                  Password
                </label>
                <div className="relative">
                  <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2"
                        style={{ color: 'var(--t4)' }} />
                  <input
                    type="password" required
                    value={password} onChange={e => setPassword(e.target.value)}
                    className="field-input with-icon"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <button
                type="submit" disabled={loading}
                className="w-full py-2.5 rounded-lg font-semibold text-sm mt-2
                           active:scale-[0.99] transition-all glow-accent
                           disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
                onMouseEnter={e => !loading && (e.currentTarget.style.background = 'var(--accent-hover)')}
                onMouseLeave={e => e.currentTarget.style.background = 'var(--accent)'}
              >
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
            </form>

            <div className="text-center mt-4">
              <Link to="/forgot-password" className="text-xs font-medium" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                Forgot password?
              </Link>
            </div>
          </div>
        )}

        <p className="text-center text-xs mt-6" style={{ color: 'var(--t5)' }}>
          heLLM v2.0 · Enterprise LLM Governance
        </p>
      </div>
    </div>
  )
}
