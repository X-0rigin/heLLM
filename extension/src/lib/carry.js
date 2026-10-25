// Carry (conversation transfer) enablement, as delivered by GET /api/policy:
//   carry: { enabled: boolean, source: string }
// Stored on every policy sync; read by the transfer dispatcher now and by the
// FAB (when ported) to decide whether to render at all.
//
// Fail closed: with no synced flag the transfer is refused, with a message
// that says why. A device identity on a personal workspace is enabled by the
// backend (source 'personal'), so a fresh install passes after its first sync.

export function carryBlockedReason(carry) {
  if (!carry || typeof carry.enabled !== 'boolean') {
    return 'Carry is not available yet: the policy has not synced. Try again in a moment.';
  }
  if (carry.enabled) return null;
  switch (carry.source) {
    case 'not_targeted':
      return 'Carry is enabled for your organisation but not for your account. Ask your admin to add you under Carry access.';
    case 'disabled':
    default:
      return 'Carry is disabled for your organisation. Ask your admin to enable it under Carry access.';
  }
}

export function carryEnabled(carry) {
  return carryBlockedReason(carry) === null;
}
