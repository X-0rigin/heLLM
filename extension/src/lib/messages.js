// Every message type exchanged between background, content scripts and popup.
export const MSG = {
  // DLP (pre-existing)
  GET_POLICY:         'GET_POLICY',          // content → bg: cached rules + llms
  REPORT_VIOLATION:   'REPORT_VIOLATION',    // content → bg
  GET_LLM_STATUS:     'GET_LLM_STATUS',      // content → bg: is this LLM blocked?
  REFETCH_POLICY:     'REFETCH_POLICY',      // popup → bg: sync now
  SET_ENABLED:        'SET_ENABLED',         // popup → content
  SHOW_BLOCK_OVERLAY: 'SHOW_BLOCK_OVERLAY',  // bg → content
  SHOW_SCAN_RESULTS:  'SHOW_SCAN_RESULTS',   // bg → content (right-click scan)

  // Transfer (ported from Bearer)
  CAPTURE_REQUEST:    'CAPTURE_REQUEST',     // ui → bg: capture the sender's tab
  CAPTURE_FROM_TAB:   'CAPTURE_FROM_TAB',    // bg → content: run handler.capture()
  CAPTURE_RESULT:     'CAPTURE_RESULT',      // bg → ui (reply type)
  TRANSFER_REQUEST:   'TRANSFER_REQUEST',    // ui → bg: render + open target tab(s)
  INJECT_REQUEST:     'INJECT_REQUEST',      // bg → content (target tab)
  CONTENT_READY:      'CONTENT_READY',       // content → bg: composer is in the DOM
  TRANSFER_RESULT:    'TRANSFER_RESULT',     // bg → source tab + runtime listeners
  BROADCAST_COMPLETE: 'BROADCAST_COMPLETE',  // bg → source tab: all targets settled
  FOCUS_TAB:          'FOCUS_TAB',           // ui → bg
  ESTIMATE_BUDGETS:   'ESTIMATE_BUDGETS',    // ui → bg: per-target token estimate
};
