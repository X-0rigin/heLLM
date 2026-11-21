// The violation report sent to POST /api/violations. rule_id links it to the
// rule that triggered it, so the console can show and filter by rule type.
export function buildViolationBody(payload, stored = {}) {
  const ruleId = Number(payload.rule_id);
  return {
    rule_id:          Number.isInteger(ruleId) && ruleId > 0 ? ruleId : null,
    keyword:          payload.keyword,
    action:           payload.action,
    rule_type:        payload.rule_type         || 'keyword',
    url:              payload.url               || null,
    snippet:          payload.snippet           || null,
    original_snippet: payload.original_snippet  || null,
    redacted_snippet: payload.redacted_snippet  || null,
    timestamp:        payload.timestamp         || null,
    user_email:       payload.user_email        || stored.hellm_user_email || null,
    user_name:        payload.user_name         || stored.hellm_user_name  || null,
  };
}
