// Violations to CSV, shared by the Violations page and the Overview export.
const HEADERS = ['id', 'keyword', 'action', 'status', 'rule_type', 'user_email', 'user_name', 'url', 'snippet', 'created_at']

function cell(v) {
  let s = (v ?? '').toString()
  // Spreadsheet formula injection: a cell starting with these is data, not a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return `"${s.replace(/"/g, '""')}"`
}

export function exportViolationsCsv(rows, filename = `hellm-violations-${new Date().toISOString().slice(0, 10)}.csv`) {
  const lines = [HEADERS.join(','), ...rows.map(r => HEADERS.map(h => cell(r[h])).join(','))]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
