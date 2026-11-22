import { ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react'

export function SortIcon({ col, sortCol, sortDir }) {
  if (sortCol !== col) return <ChevronsUpDown size={11} style={{ opacity: 0.35, marginLeft: 3, flexShrink: 0 }} />
  return sortDir === 'asc'
    ? <ChevronUp   size={11} style={{ color: '#2563eb', marginLeft: 3, flexShrink: 0 }} />
    : <ChevronDown size={11} style={{ color: '#2563eb', marginLeft: 3, flexShrink: 0 }} />
}

