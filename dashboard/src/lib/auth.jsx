import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import api from './api'
import { getToken, setToken as storeToken, clearToken } from './tokenStore'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getToken())
  const [user,  setUser]  = useState(null)

  // Fetch user profile whenever token changes
  useEffect(() => {
    if (!token) { setUser(null); return }
    api.get('/auth/me')
      .then(({ data }) => setUser(data.user))
      .catch(() => {})
  }, [token])

  const login = useCallback(async (email, password, { persist = false } = {}) => {
    const { data } = await api.post('/auth/login', { email, password, source: 'console' })
    storeToken(data.token, { persist })
    setToken(data.token)
    return data.token
  }, [])

  // Completes a signup handoff: exchanges the single-use code for a session.
  const redeemHandoff = useCallback(async (code) => {
    const { data } = await api.post('/auth/handoff', { code })
    storeToken(data.token, { persist: false })
    setToken(data.token)
  }, [])

  const logout = useCallback(() => {
    clearToken()
    setToken(null)
    setUser(null)
  }, [])

  const refreshUser = useCallback(() => {
    if (!token) return
    api.get('/auth/me').then(({ data }) => setUser(data.user)).catch(() => {})
  }, [token])

  return (
    <AuthContext.Provider value={{ token, user, login, redeemHandoff, logout, refreshUser, isAuthed: !!token }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
