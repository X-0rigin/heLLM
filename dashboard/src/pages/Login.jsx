import { useState } from 'react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, ShieldCheck, ArrowLeftRight, LineChart } from 'lucide-react'
import { useAuth } from '../lib/auth'
import LogoMark from '../components/ui/LogoMark'

const FEATURES = [
  [ShieldCheck, 'Warn, redact or block by rule', 'Keywords, patterns, file uploads and code, with group and user scope.'],
  [ArrowLeftRight, 'Carry conversations between tools', 'Every transfer is checked against the same rules before it leaves.'],
  [LineChart, 'One console for the whole workspace', 'Violations, platforms, users and access in one place.'],
]

// Message for a failed sign-in, from the API's status and code.
function signInError(err) {
  const status = err.response?.status
  const data = err.response?.data ?? {}
  if (!err.response) return 'Could not reach heLLM. Check your connection and try again.'
  if (status === 429) return 'Too many attempts. Wait a few minutes, then try again.'
  if (status === 403 && data.code === 'user_inactive') return 'This account has been deactivated. Ask your workspace owner to reactivate it.'
  if (status === 403) return 'This account uses the browser extension only. Ask your workspace owner if you need console access.'
  if (status === 401 || status === 400) return 'That email and password do not match an account.'
  return data.error || 'Sign-in failed. Try again.'
}

export default function Login() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [persist, setPersist] = useState(false)
  const [error, setError] = useState(params.get('error') === 'invalid_token' ? 'That sign-in link has expired or was already used. Sign in with the email and password you just chose.' : null)
  const [loading, setLoading] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (!email.trim() || !password) { setError('Enter your work email and password.'); return }
    setLoading(true)
    try {
      await login(email.trim(), password, { persist })
      navigate('/dashboard')
    } catch (err) {
      setError(signInError(err))
      setLoading(false)
    }
  }

  return (
    <div className="ds-signin">
      <aside className="ds-signin-brand">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <LogoMark size={36} tile="#243129" radius={9} />
          <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: '0.04em' }}>heLLM</span>
        </div>

        <div className="ds-signin-story" style={{ display: 'flex', flexDirection: 'column', gap: 28, maxWidth: 440 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h1 style={{ margin: 0, fontSize: 32, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2 }}>Safe AI adoption, enforced in the browser.</h1>
            <p style={{ margin: 0, fontSize: 15, color: '#B8C2BC', lineHeight: 1.55 }}>Policies run before a prompt reaches Claude, ChatGPT, Gemini and the other AI tools heLLM supports.</p>
          </div>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {FEATURES.map(([Icon, title, sub]) => (
              <li key={title} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 7, background: '#243129', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
                  <Icon size={15} color="#2EB76A" strokeWidth={2} />
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 14, fontWeight: 500 }}>{title}</span>
                  <span style={{ fontSize: 13, color: '#8F9B94' }}>{sub}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div style={{ fontSize: 12, color: '#8F9B94', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <span>heLLM console</span>
          <a href="mailto:support@hellm.io" style={{ color: '#B8C2BC' }}>Support</a>
        </div>
      </aside>

      <main className="ds-signin-main">
        <div style={{ width: 400, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>Sign in to the console</h2>
            <p className="ds-caption" style={{ margin: 0, fontSize: 13 }}>For workspace admins. Employees use the browser extension.</p>
          </div>

          <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {error && <div role="alert" style={{ fontSize: 13, color: 'var(--ds-block-fg)', background: 'var(--ds-block-bg)', borderRadius: 8, padding: '10px 12px' }}>{error}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label htmlFor="email" className="ds-label">Work email</label>
              <input id="email" type="email" className="ds-input ds-input-lg" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="username" autoFocus required />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label htmlFor="password" className="ds-label">Password</label>
                <Link to="/forgot-password" className="ds-link" style={{ fontSize: 12 }}>Forgot password?</Link>
              </div>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input id="password" type={show ? 'text' : 'password'} className="ds-input ds-input-lg" value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="Enter your password" autoComplete="current-password" required style={{ paddingRight: 44 }} />
                <button type="button" className="ds-ibtn" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(s => !s)} style={{ position: 'absolute', right: 5 }}>
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--ds-text-2)', cursor: 'pointer' }}>
              <input type="checkbox" className="ds-check" checked={persist} onChange={e => setPersist(e.target.checked)} />
              <span>Keep me signed in on this device</span>
            </label>
            <button type="submit" className="ds-btn primary" disabled={loading} style={{ height: 42, width: '100%', justifyContent: 'center', fontSize: 14 }}>
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="ds-caption" style={{ margin: 0, textAlign: 'center' }}>Need an account? Ask your workspace owner to add you from Users.</p>
        </div>
      </main>
    </div>
  )
}
