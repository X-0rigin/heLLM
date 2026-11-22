// Per-device record of this browser's recent matches, for the popup's
// "latest activity" line. Stored only in chrome.storage.local.
//
// Silent-log matches are excluded: those rules exist so the employee is not
// told, and the popup must not reveal them.

const dayOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Returns the next activity record after a reported violation.
export function recordActivity(prev, { keyword, action }, now = Date.now()) {
  if (!keyword || !action || action === 'silent_log') return prev ?? null;
  const day = dayOf(now);
  const today = prev && prev.day === day ? prev.today + 1 : 1;
  return { day, today, last: { keyword, action, at: now } };
}

// Today's count, which resets at local midnight.
export function todayCount(activity, now = Date.now()) {
  return activity && activity.day === dayOf(now) ? activity.today : 0;
}
