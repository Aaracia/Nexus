import { useState } from 'react'
import useInvestigationStore from '../../stores/investigationStore'
import { NODE_ICONS, getNodeTypeLabel } from '../../utils/graphHelpers'
import './Sidebar.css'

export default function Sidebar() {
  const {
    currentInvestigation,
    graphData,
    addNode,
    runningTools,
    auditLogs,
  } = useInvestigationStore()

  const [activeType, setActiveType] = useState(null)
  const [nodeForm, setNodeForm] = useState({ label: '', value: '' })

  const handleAddNodeSubmit = (e) => {
    e.preventDefault()
    if (!nodeForm.value || !activeType) return
    
    addNode(currentInvestigation.id, {
      node_type: activeType,
      label: nodeForm.label || `${getNodeTypeLabel(activeType)}: ${nodeForm.value}`,
      value: nodeForm.value
    })
    
    // Reset form
    setNodeForm({ label: '', value: '' })
    setActiveType(null)
  }

  return (
    <aside className="sidebar">
      {/* ── MISSION SECTION ── */}
      <div className="sidebar-section">
        <div className="sidebar-section-title">Mission</div>
        {currentInvestigation ? (
          <>
            <h2 className="sidebar-investigation-name">{currentInvestigation.name}</h2>
            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <span className={`badge badge-${currentInvestigation.status}`}>{currentInvestigation.status}</span>
              <span className="badge badge-type">
                {NODE_ICONS[currentInvestigation.target_type] || '🔍'} {currentInvestigation.target_type}
              </span>
            </div>
            {currentInvestigation.description && (
              <p className="sidebar-description">{currentInvestigation.description}</p>
            )}
          </>
        ) : (
          <div className="loading-shimmer" style={{ height: 60, borderRadius: 8 }} />
        )}
      </div>

      {/* ── ENTITY PALETTE ── */}
      <div className="sidebar-section">
        <div className="sidebar-section-title">Palette d'Entités</div>
        <p style={{ fontSize: '0.725rem', color: 'var(--text-muted)', marginBottom: '12px', lineHeight: 1.4 }}>
          Cliquez sur un type d'entité ci-dessous pour l'ajouter manuellement au graphe :
        </p>
        <div className="entity-palette-grid">
          {Object.entries(NODE_ICONS).map(([type, icon]) => (
            <button
              key={type}
              className={`palette-item-btn ${activeType === type ? 'active' : ''}`}
              onClick={() => {
                setActiveType(activeType === type ? null : type)
                setNodeForm({ label: '', value: '' })
              }}
              title={getNodeTypeLabel(type)}
            >
              <span className="palette-icon">{icon}</span>
              <span className="palette-label">{getNodeTypeLabel(type)}</span>
            </button>
          ))}
        </div>

        {activeType && (
          <form className="palette-creation-form" onSubmit={handleAddNodeSubmit}>
            <div className="palette-creation-title">
              Créer : {NODE_ICONS[activeType]} {getNodeTypeLabel(activeType)}
            </div>
            <input
              className="input"
              placeholder="Label (Ex: Twitter de Jean)"
              value={nodeForm.label}
              onChange={e => setNodeForm(prev => ({ ...prev, label: e.target.value }))}
              style={{ fontSize: '0.75rem', padding: '6px 8px' }}
            />
            <input
              className="input"
              placeholder="Valeur (Ex: URL, email, pseudo)"
              value={nodeForm.value}
              required
              onChange={e => setNodeForm(prev => ({ ...prev, value: e.target.value }))}
              style={{ fontSize: '0.75rem', padding: '6px 8px' }}
            />
            <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
              <button type="submit" className="btn btn-primary btn-sm" style={{ flex: 1, padding: '4px 8px', fontSize: '0.75rem' }}>
                Ajouter
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveType(null)} style={{ flex: 1, padding: '4px 8px', fontSize: '0.75rem' }}>
                Annuler
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ── ACTIVE TASKS ── */}
      {runningTools.length > 0 && (
        <div className="sidebar-section">
          <div className="sidebar-section-title" style={{ color: 'var(--color-primary-hover)' }}>
            ⚡ Active Tasks ({runningTools.length})
          </div>
          <div className="sidebar-running-tools">
            {runningTools.map((t, idx) => (
              <div key={idx} className="sidebar-running-tool-item">
                <span className="spinner-indicator" />
                <span className="sidebar-running-tool-name">{t.tool} scanning...</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── EXTRACTED PII ── */}
      {(() => {
        const piiNodes = graphData.nodes.filter(n => ['email', 'phone', 'location', 'person'].includes(n.node_type))
        if (piiNodes.length === 0) return null
        return (
          <div className="sidebar-section">
            <div className="sidebar-section-title" style={{ color: 'var(--color-success)' }}>
              Données PII Extraites ({piiNodes.length})
            </div>
            <div className="sidebar-audit-list" style={{ maxHeight: '150px' }}>
              {piiNodes.map(node => (
                <div key={node.id} className="sidebar-audit-item" style={{ cursor: 'pointer' }}>
                  <div className="sidebar-audit-header">
                    <span className="sidebar-audit-type">
                      {NODE_ICONS[node.node_type] || '📌'} {getNodeTypeLabel(node.node_type)}
                    </span>
                  </div>
                  <div className="sidebar-audit-details" style={{ wordBreak: 'break-all' }}>
                    <strong>{node.value}</strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      {/* ── AUDIT TRAIL ── */}
      <div className="sidebar-section">
        <div className="sidebar-section-title">Audit Trail</div>
        <div className="sidebar-audit-list">
          {auditLogs.length === 0 ? (
            <div className="sidebar-empty-text">Aucune action enregistrée.</div>
          ) : (
            auditLogs.slice(0, 10).map((log) => {
              let details = {}
              try {
                details = JSON.parse(log.details_json)
              } catch {}
              return (
                <div key={log.id} className="sidebar-audit-item">
                  <div className="sidebar-audit-header">
                    <span className="sidebar-audit-type" style={{ color: log.event_type === 'TOOL_FAILED' ? 'var(--color-danger)' : 'var(--color-primary-hover)' }}>
                      {log.event_type}
                    </span>
                    <span className="sidebar-audit-time">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="sidebar-audit-details">
                    {log.event_type === 'TOOL_EXECUTED' && (
                      <span>
                        Outil <strong>{details.tool}</strong> : succès (+{details.nodes_added} nœuds en {details.duration_seconds?.toFixed(1)}s)
                      </span>
                    )}
                    {log.event_type === 'TOOL_FAILED' && (
                      <span className="text-danger">
                        Échec <strong>{details.tool}</strong> : {details.error}
                      </span>
                    )}
                    {log.event_type === 'INVESTIGATION_CREATED' && (
                      <span>Mission créée sur la cible "{details.target}"</span>
                    )}
                    {log.event_type === 'NODE_ADDED' && (
                      <span>Nœud manuel ({details.node_type}) ajouté : {details.label}</span>
                    )}
                    {log.event_type === 'EDGE_ADDED' && (
                      <span>Relation "{details.relationship}" ajoutée</span>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* ── GRAPH STATISTICS ── */}
      <div className="sidebar-section" style={{ borderBottom: 'none' }}>
        <div className="sidebar-section-title">Statistiques</div>
        <div className="sidebar-stat-row">
          <span>Nœuds</span>
          <span className="mono">{graphData.nodes.length}</span>
        </div>
        <div className="sidebar-stat-row">
          <span>Relations</span>
          <span className="mono">{graphData.edges.length}</span>
        </div>
        <div className="sidebar-stat-bar">
          <div className="sidebar-stat-bar-fill" style={{ width: `${Math.min(graphData.nodes.length * 5, 100)}%` }} />
        </div>
      </div>
    </aside>
  )
}
