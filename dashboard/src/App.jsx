import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { ThemeProvider } from './lib/theme'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import Rules from './pages/Rules'
import LLMs from './pages/LLMs'
import Violations from './pages/Violations'
import Settings from './pages/Settings'
import Users from './pages/Users'
import UserDetail from './pages/UserDetail'
import SearchPage from './pages/Search'
import Groups from './pages/Groups'
import GroupDetail from './pages/GroupDetail'
import Notifications from './pages/Notifications'
import CarryAccess from './pages/CarryAccess'
import AuthCallback from './pages/AuthCallback'
import Usage from './pages/Usage'
import ContactRequests from './pages/ContactRequests'

function Protected({ children }) {
  const { isAuthed } = useAuth()
  return isAuthed ? children : <Navigate to="/login" replace />
}

function Layout({ children }) {
  return (
    <div className="ds-shell">
      <Sidebar />
      <div className="ds-main">
        <Header />
        <main style={{ flex: 1, minWidth: 0 }}>
          {children}
        </main>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={
              <Protected><Layout><Dashboard /></Layout></Protected>
            } />
            <Route path="/rules" element={
              <Protected><Layout><Rules /></Layout></Protected>
            } />
            <Route path="/llms" element={
              <Protected><Layout><LLMs /></Layout></Protected>
            } />
            <Route path="/users" element={
              <Protected><Layout><Users /></Layout></Protected>
            } />
            <Route path="/users/:id" element={
              <Protected><Layout><UserDetail /></Layout></Protected>
            } />
            <Route path="/groups" element={
              <Protected><Layout><Groups /></Layout></Protected>
            } />
            <Route path="/groups/:id" element={
              <Protected><Layout><GroupDetail /></Layout></Protected>
            } />
            <Route path="/violations" element={
              <Protected><Layout><Violations /></Layout></Protected>
            } />
            <Route path="/carry-access" element={
              <Protected><Layout><CarryAccess /></Layout></Protected>
            } />
            <Route path="/settings" element={
              <Protected><Layout><Settings /></Layout></Protected>
            } />
            <Route path="/search" element={
              <Protected><Layout><SearchPage /></Layout></Protected>
            } />
            <Route path="/notifications" element={
              <Protected><Layout><Notifications /></Layout></Protected>
            } />
            <Route path="/owner/usage" element={
              <Protected><Layout><Usage /></Layout></Protected>
            } />
            <Route path="/owner/contact" element={
              <Protected><Layout><ContactRequests /></Layout></Protected>
            } />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  )
}
