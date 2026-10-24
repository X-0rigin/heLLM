import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTheme } from '../lib/theme'
import { Mail, ArrowLeft, Sun, Moon, CheckCircle } from 'lucide-react'
import api from '../lib/api'

export default function ForgotPassword() {
  const { isDark, toggle } = useTheme()
  const [email, setEmail]     = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent]       = useState(false)
  const [error, setError]     = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await api.post('/auth/forgot-password', { email: email.trim() })
      setSent(true)
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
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
          {sent ? (
            <div className="space-y-4 text-center">
              <div className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center"
                style={{ background: 'rgba(22,163,74,0.08)', border: '1px solid rgba(22,163,74,0.15)' }}>
                <CheckCircle size={24} style={{ color: '#16a34a' }} />
              </div>
              <h2 className="font-semibold text-sm" style={{ color: 'var(--t1)' }}>Check your inbox</h2>
              <p className="text-xs" style={{ color: 'var(--t3)', lineHeight: 1.6 }}>
                If an account exists for <strong>{email}</strong>, a reset link has been sent. The link expires in 1 hour.
              </p>
              <Link to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-medium mt-2"
                style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                <ArrowLeft size={12} /> Back to sign in
              </Link>
            </div>
          ) : (
            <>
              <h2 className="font-semibold text-sm mb-1" style={{ color: 'var(--t1)' }}>Reset your password</h2>
              <p className="text-xs mb-5" style={{ color: 'var(--t4)' }}>
                Enter your email and we'll send you a reset link.
              </p>

              {error && (
                <div className="p-3 rounded-lg text-xs mb-4"
                  style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)', color: '#ef4444' }}>
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider mb-1.5" style={{ color: 'var(--t4)' }}>
                    Email
                  </label>
                  <div className="relative">
                    <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--t4)' }} />
                    <input
                      type="email" required autoFocus
                      value={email} onChange={e => setEmail(e.target.value)}
                      className="field-input with-icon"
                      placeholder="you@company.com"
                    />
                  </div>
                </div>

                <button type="submit" disabled={loading}
                  className="w-full py-2.5 rounded-lg font-semibold text-sm active:scale-[0.99] transition-all glow-accent disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
                  onMouseEnter={e => !loading && (e.currentTarget.style.background = 'var(--accent-hover)')}
                  onMouseLeave={e => e.currentTarget.style.background = 'var(--accent)'}>
                  {loading ? 'Sending…' : 'Send Reset Link'}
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
