import { useNavigate } from 'react-router-dom'
import useInvestigationStore from '../../stores/investigationStore'
import { formatRelativeTime, NODE_ICONS } from '../../utils/graphHelpers'
import './InvestigationCard.css'

const STATUS_COLORS = {
  active: 'var(--color-success)',
  completed: 'var(--color-info)',
  archived: 'var(--text-muted)',
}

export default function InvestigationCard({ investigation, style }) {
  const navigate = useNavigate()
  const deleteInvestigation = useInvestigationStore(s => s.deleteInvestigation)
  const { id, name, description, status, target_type, target_value, node_count, edge_count, tags, updated_at } = investigation
  const tagList = tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : []
  const statusColor = STATUS_COLORS[status] || STATUS_COLORS.active

  const handleClick = () => navigate(`/investigation/${id}`)
  const handleDelete = (e) => {
    e.stopPropagation()
    if (window.confirm('Delete this investigation?')) {
      deleteInvestigation(id)
    }
  }

  return (
    <div className="investigation-card" onClick={handleClick} style={style}>
      <div className="investigation-card-bar" style={{ background: `linear-gradient(90deg, ${statusColor}, transparent)` }} />
      <button className="investigation-card-delete" onClick={handleDelete} title="Delete">
        🗑️
      </button>
      <div className="investigation-card-body">
        <div className="investigation-card-header">
          <h3 className="investigation-card-name">{name}</h3>
          <span className={`badge badge-${status}`}>{status}</span>
        </div>
        {description && (
          <p className="investigation-card-desc">{description}</p>
        )}
        <div className="investigation-card-target">
          <span>{NODE_ICONS[target_type] || '🔍'}</span>
          <span className="mono">{target_value}</span>
        </div>
        <div className="investigation-card-stats">
          <span className="investigation-card-stat">🔵 {node_count || 0} nodes</span>
          <span className="investigation-card-stat">🔗 {edge_count || 0} edges</span>
        </div>
        {tagList.length > 0 && (
          <div className="investigation-card-tags">
            {tagList.map(tag => (
              <span key={tag} className="tag">{tag}</span>
            ))}
          </div>
        )}
        <div className="investigation-card-footer">
          <span className="investigation-card-time">Updated {formatRelativeTime(updated_at)}</span>
        </div>
      </div>
    </div>
  )
}
