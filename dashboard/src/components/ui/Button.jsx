// variant: 'default' | 'primary' | 'icon'. Icon-only buttons need an aria-label.
export default function Button({ variant = 'default', className = '', type = 'button', children, ...rest }) {
  const cls = ['ds-btn', variant === 'primary' && 'primary', variant === 'icon' && 'icon', className].filter(Boolean).join(' ')
  return <button type={type} className={cls} {...rest}>{children}</button>
}
