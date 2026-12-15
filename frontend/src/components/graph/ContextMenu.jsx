import { useEffect, useRef } from 'react'
import './ContextMenu.css'

const BASE_ITEMS = [
  { action: 'edit', icon: '✏️', label: 'Edit Node' },
  { action: 'connect', icon: '🔗', label: 'Create Connection' },
  { action: 'copy', icon: '📋', label: 'Copy Value' },
  { action: 'analyze', icon: '🤖', label: 'Analyze with AI' },
  { action: 'divider' },
  { action: 'delete', icon: '🗑️', label: 'Delete Node', danger: true },
  { action: 'delete_cascade', icon: '🧹', label: 'Delete (Cascade)', danger: true },
]

export default function ContextMenu({ x, y, nodeId, nodeType, onClose, onAction }) {
  const menuRef = useRef(null)

  useEffect(() => {
    const handleClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose()
      }
    }
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  // Adjust position to stay in viewport
  const style = {
    left: Math.min(x, window.innerWidth - 220),
    top: Math.min(y, window.innerHeight - 300),
  }

  const tools = []

  if (nodeType === 'username' || nodeType === 'person') {
    tools.push({ action: 'run_maigret', icon: '🕵️', label: 'Run Maigret' })
    tools.push({ action: 'run_dorker', icon: '🦆', label: 'Run Dork Search' })
  } else if (nodeType === 'email' || nodeType === 'phone') {
    tools.push({ action: 'run_dorker', icon: '🦆', label: 'Run Dork Search' })
  } else if (nodeType === 'url' || nodeType === 'social_profile') {
    tools.push({ action: 'open_url', icon: '🔗', label: 'Open in Browser' })
    tools.push({ action: 'run_pii_extractor', icon: '🧬', label: 'Run PII Extractor' })
  }

  const menuItems = tools.length > 0 
    ? [...tools, { action: 'divider' }, ...BASE_ITEMS] 
    : BASE_ITEMS;

  return (
    <div className="context-menu" ref={menuRef} style={style}>
      {menuItems.map((item, i) => {
        if (item.action === 'divider' || item.action === 'divider_scan') {
          return <div key={i} className="context-menu-divider" />
        }
        return (
          <button
            key={item.action}
            className={`context-menu-item ${item.danger ? 'danger' : ''}`}
            onClick={() => {
              onAction(item.action, nodeId)
              onClose()
            }}
          >
            <span className="context-menu-item-icon">{item.icon}</span>
            <span className="context-menu-item-label">{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
