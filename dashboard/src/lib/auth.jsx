import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import api from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('hellm_token'))
  const [user,  setUser]  = useState(null)

  // Fetch user profile whenever token changes
  useEffect(() => {
    if (!token) { setUser(null); return }
    api.get('/auth/me')
      .then(({ data }) => setUser(data.user))
      .catch(() => {})
  }, [token])

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password, source: 'console' })
    localStorage.setItem('hellm_token', data.token)
    setToken(data.token)
    return data.token
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem('hellm_token')
    setToken(null)
    setUser(null)
  }, [])

  const refreshUser = useCallback(() => {
    if (!token) return
    api.get('/auth/me').then(({ data }) => setUser(data.user)).catch(() => {})
  }, [token])

  return (
    <AuthContext.Provider value={{ token, user, login, logout, refreshUser, isAuthed: !!token }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
