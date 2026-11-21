import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'

// Landing page after signup on hellm.io. The site redirects here with a
// single-use code (never a session token); the code leaves the address bar
// before anything else happens and is exchanged with the server once.
export default function AuthCallback() {
  const { redeemHandoff } = useAuth()
  const navigate = useNavigate()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const code = new URLSearchParams(window.location.search).get('code')
    window.history.replaceState(null, '', window.location.pathname)
    if (!code) { navigate('/login?error=invalid_token', { replace: true }); return }
    redeemHandoff(code)
      .then(() => navigate('/dashboard', { replace: true }))
      .catch(() => navigate('/login?error=invalid_token', { replace: true }))
  }, [redeemHandoff, navigate])

  return (
    <div role="status" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: 'var(--ds-page)', color: 'var(--ds-text-3)', fontSize: 14 }}>
      Setting up your workspace…
    </div>
  )
}
