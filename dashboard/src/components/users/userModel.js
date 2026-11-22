// Vocabulary shared by the Users page and its dialogs.

export const ROLE_TILES = [
  ['employee', 'Employee', 'Uses AI tools under your rules'],
  ['manager', 'Manager', 'Also sees violations for their groups'],
  ['admin', 'Admin', 'Manages rules, platforms and users'],
]
export const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', manager: 'Manager', employee: 'Employee' }

const WEEK_MS = 7 * 24 * 3600 * 1000

// Extension coverage from the last policy fetch.
export function extensionState(u, now = Date.now()) {
  if (!u.extension_seen_at) return 'never'
  return now - new Date(u.extension_seen_at).getTime() <= WEEK_MS ? 'active' : 'stale'
}

// A member can be re-invited until they first sign in anywhere.
export const canResend = (u) => u.status === 'active' && !u.last_login_at && !u.extension_seen_at && u.role !== 'owner'

// Admins can reset any active member's password; only the owner resets the owner.
export const canResetPassword = (u, meId) => u.status === 'active' && (u.role !== 'owner' || u.id === meId)
