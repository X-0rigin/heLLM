// Toast shown by console pages after an action.

export function Toast({ message, type }) {
  return (
    <div
      role="status"
      className="fixed bottom-6 right-6 z-[9999] px-4 py-3 rounded-lg text-sm font-medium text-white animate-slide-up"
      style={{ background: type === 'success' ? '#10b981' : '#ef4444', boxShadow: '0 4px 20px rgba(0,0,0,0.25)', maxWidth: 360 }}
    >
      {message}
    </div>
  )
}
