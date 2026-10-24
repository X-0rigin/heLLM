import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

export default function AuthCallback() {
  const [params] = useSearchParams()
  const navigate = useNavigate()

  useEffect(() => {
    const token = params.get('token')
    if (token) {
      localStorage.setItem('hellm_token', token)
      navigate('/dashboard', { replace: true })
    } else {
      navigate('/login?error=invalid_token', { replace: true })
    }
  }, [params, navigate])

  return (
    <div style={{
      display: 'flex', justifyContent: 'center', alignItems: 'center',
      height: '100vh', color: 'var(--t3)', fontSize: 14,
    }}>
      Setting up your account...
    </div>
  )
}
