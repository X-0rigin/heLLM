// The viewer's IANA timezone, sent to the API so "today" means their calendar day.
export function browserTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

// "Just now", "21 min ago", "3 hr ago", "Yesterday", else "18 Nov".
export function relativeTime(ts, now = Date.now()) {
  const t = new Date(ts).getTime()
  const s = Math.max(0, Math.floor((now - t) / 1000))
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  const today = new Date(now); today.setHours(0, 0, 0, 0)
  if (t >= today.getTime()) return `${Math.floor(s / 3600)} hr ago`
  if (t >= today.getTime() - 86400000) return 'Yesterday'
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function minutesAgo(ts, now = Date.now()) {
  const m = Math.floor((now - new Date(ts).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m === 1) return '1 minute ago'
  return `${m} minutes ago`
}
