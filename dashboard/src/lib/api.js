import axios from 'axios'
import { getToken, clearToken } from './tokenStore'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL
    ? `${import.meta.env.VITE_API_URL}/api`
    : '/api',
})

api.interceptors.request.use(cfg => {
  const token = getToken()
  if (token) cfg.headers.Authorization = `Bearer ${token}`
  return cfg
})

api.interceptors.response.use(
  r => r,
  err => {
    // An expired or revoked session goes back to sign-in. Failed sign-in and
    // handoff attempts are also 401s; those pages show the error themselves.
    const url = err.config?.url ?? ''
    const isSignIn = url.endsWith('/auth/login') || url.endsWith('/auth/handoff')
    if (err.response?.status === 401 && !isSignIn) {
      clearToken()
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export default api
