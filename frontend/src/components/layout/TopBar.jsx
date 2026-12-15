import { Link, useLocation } from 'react-router-dom'
import useInvestigationStore from '../../stores/investigationStore'
import './TopBar.css'

const LLM_MODELS = [
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'claude-sonnet', label: 'Claude Sonnet' },
  { value: 'gemini-pro', label: 'Gemini Pro' },
  { value: 'llama-3', label: 'Llama 3' },
  { value: 'local-llm', label: 'Local LLM' },
]

export default function TopBar() {
  const location = useLocation()
  const currentInvestigation = useInvestigationStore((s) => s.currentInvestigation)

  const renderBreadcrumb = () => {
    const path = location.pathname

    if (path === '/') {
      return (
        <div className="topbar-breadcrumb">
          <span className="topbar-breadcrumb-item active">Dashboard</span>
        </div>
      )
    }

    if (path.startsWith('/investigation')) {
      const name = currentInvestigation?.name || 'Untitled'
      return (
        <div className="topbar-breadcrumb">
          <Link to="/" className="topbar-breadcrumb-item link">
            Dashboard
          </Link>
          <span className="topbar-breadcrumb-sep">›</span>
          <span className="topbar-breadcrumb-item">Investigation</span>
          <span className="topbar-breadcrumb-sep">›</span>
          <span className="topbar-breadcrumb-item active">{name}</span>
        </div>
      )
    }

    // Fallback – capitalise the first path segment
    const segment = path.split('/').filter(Boolean)[0] || 'Page'
    const label = segment.charAt(0).toUpperCase() + segment.slice(1)
    return (
      <div className="topbar-breadcrumb">
        <Link to="/" className="topbar-breadcrumb-item link">
          Dashboard
        </Link>
        <span className="topbar-breadcrumb-sep">›</span>
        <span className="topbar-breadcrumb-item active">{label}</span>
      </div>
    )
  }

  return (
    <header className="topbar">
      <div className="topbar-inner">
        {/* ---- Left: Logo ---- */}
        <Link to="/" className="topbar-logo">
          <span className="topbar-logo-icon">🛡️</span>
          <span className="topbar-logo-text">Nexus</span>
        </Link>

        {/* ---- Center: Breadcrumb ---- */}
        {renderBreadcrumb()}

        {/* ---- Right: Actions ---- */}
        <div className="topbar-actions">
          <select className="topbar-select" defaultValue="local-llm" aria-label="LLM model selector">
            {LLM_MODELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <button className="topbar-btn" aria-label="Notifications" title="Notifications">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
          </button>

          <div className="topbar-avatar" title="User profile">
            OS
          </div>
        </div>
      </div>
    </header>
  )
}
