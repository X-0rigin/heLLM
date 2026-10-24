import { createContext, useContext, useEffect, useState } from 'react'

const ThemeContext = createContext(null)
const STORAGE_KEY = 'hellm_theme'

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(
    () => localStorage.getItem(STORAGE_KEY) || 'light'
  )

  useEffect(() => {
    const html = document.documentElement
    if (theme === 'dark') {
      html.classList.add('dark')
      html.classList.remove('light')
    } else {
      html.classList.remove('dark')
      html.classList.add('light')
    }
    localStorage.setItem(STORAGE_KEY, theme)
  }, [theme])

  const toggle = () => setTheme(t => t === 'dark' ? 'light' : 'dark')
  const isDark  = theme === 'dark'

  // Chart colors resolved per theme — passed to recharts as props
  const chartColors = {
    accent:  isDark ? '#00e5ff' : '#0066ff',
    lime:    isDark ? '#00ff88' : '#16a34a',
    danger:  isDark ? '#ff3366' : '#dc2626',
    warning: isDark ? '#ffb800' : '#d97706',
    grid:    isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)',
    axis:    isDark ? '#475569' : '#94a3b8',
    axisLine:isDark ? '#1e293b' : '#e2e8f0',
    tooltip: isDark ? '#e2e8f0' : '#0f172a',
    pie: isDark
      ? ['#00e5ff', '#00ff88', '#ff3366', '#ffb800', '#8b5cf6', '#f97316']
      : ['#0066ff', '#16a34a', '#dc2626', '#d97706', '#7c3aed', '#ea580c'],
  }

  return (
    <ThemeContext.Provider value={{ theme, toggle, isDark, chartColors }}>
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
