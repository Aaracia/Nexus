import './WorkspaceToolbar.css'
import useInvestigationStore from '../../stores/investigationStore'

export default function WorkspaceToolbar({
  investigationName,
  onZoomIn,
  onZoomOut,
  onResetView,
  onAutoLayout,
  onClearGraph,
  onExportReport,
  onOpenPlaybooks,
  viewMode,
  onViewModeChange,
  nodeCount,
  edgeCount
}) {
  const { 
    minConfidence, 
    setMinConfidence, 
    crossValidation, 
    setCrossValidation 
  } = useInvestigationStore()

  return (
    <div className="workspace-toolbar">
      {/* Target Title */}
      <div className="toolbar-left">
        <span className="toolbar-mission-icon">🎯</span>
        <div className="toolbar-info">
          <span className="toolbar-mission-label">Mission Active</span>
          <span className="toolbar-mission-name">{investigationName || 'Investigating...'}</span>
        </div>
      </div>

      {/* Graph Actions / View Modes */}
      <div className="toolbar-center">
        <div className="btn-group">
          <button 
            className={`btn btn-sm ${viewMode === 'graph' ? 'btn-primary' : 'btn-ghost'}`} 
            onClick={() => onViewModeChange('graph')}
          >
            🕸️ Graphe
          </button>
          <button 
            className={`btn btn-sm ${viewMode === 'map' ? 'btn-primary' : 'btn-ghost'}`} 
            onClick={() => onViewModeChange('map')}
          >
            🗺️ Carte
          </button>
          <button 
            className={`btn btn-sm ${viewMode === 'timeline' ? 'btn-primary' : 'btn-ghost'}`} 
            onClick={() => onViewModeChange('timeline')}
          >
            ⏳ Chronologie
          </button>
        </div>
        <div className="toolbar-divider" />
        <button 
          className="btn btn-ghost btn-sm toolbar-btn" 
          onClick={onAutoLayout} 
          title="Réorganiser automatiquement les entités"
          disabled={viewMode !== 'graph'}
        >
          🕸️ Auto-Layout
        </button>
        <div className="toolbar-divider" />
        <button className="btn btn-ghost btn-sm toolbar-btn" onClick={onClearGraph} title="Vider le graphe de toutes ses entités">
          🧹 Effacer Graphe
        </button>
        <div className="toolbar-divider" />
        <button className="btn btn-ghost btn-sm toolbar-btn" onClick={onExportReport} title="Télécharger le rapport d'investigation en PDF/Markdown">
          📄 Exporter Rapport
        </button>
        <div className="toolbar-divider" />
        
        {/* Filters */}
        <div className="toolbar-filters">
          <div className="filter-item">
            <label title="Score de confiance minimum">
              Confiance:
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
              <button 
                className="btn btn-ghost btn-xs" 
                style={{ padding: '0 6px', minHeight: '20px', height: '20px' }}
                onClick={() => setMinConfidence(Math.max(0, minConfidence - 0.05))}
                disabled={minConfidence <= 0}
              >
                -
              </button>
              <input 
                type="number" 
                min="0" max="100" 
                value={Math.round(minConfidence * 100)} 
                onChange={(e) => {
                  let val = parseInt(e.target.value, 10);
                  if (isNaN(val)) val = 0;
                  setMinConfidence(Math.min(1, Math.max(0, val / 100)));
                }}
                style={{ width: '40px', textAlign: 'center', height: '20px', fontSize: '0.7rem', background: 'var(--bg-surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginRight: '2px' }}>%</span>
              <button 
                className="btn btn-ghost btn-xs" 
                style={{ padding: '0 6px', minHeight: '20px', height: '20px' }}
                onClick={() => setMinConfidence(Math.min(1, minConfidence + 0.05))}
                disabled={minConfidence >= 1}
              >
                +
              </button>
            </div>
          </div>
          <div className="filter-item checkbox-item">
            <label title="Afficher uniquement les nœuds vérifiés par au moins 2 sources">
              <input 
                type="checkbox" 
                checked={crossValidation} 
                onChange={(e) => setCrossValidation(e.target.checked)} 
              />
              Croisée
            </label>
          </div>
        </div>
      </div>

      {/* Zoom / Export Controls */}
      <div className="toolbar-right">
        <button className="btn btn-primary btn-sm" onClick={onOpenPlaybooks} title="Lancer un Playbook métier">
          📚 Playbooks
        </button>
        <div className="toolbar-divider" />
        <div className="toolbar-stats">
          <span>{nodeCount} entités</span>
          <span className="toolbar-dot" />
          <span>{edgeCount} relations</span>
        </div>
        <div className="toolbar-divider" />
        <div className="zoom-controls">
          <button className="btn btn-ghost btn-sm zoom-btn" onClick={onZoomOut} title="Zoom Arrière">➖</button>
          <button className="btn btn-ghost btn-sm zoom-btn" onClick={onResetView} title="Recadrer la vue">🔄 Centrer</button>
          <button className="btn btn-ghost btn-sm zoom-btn" onClick={onZoomIn} title="Zoom Avant">➕</button>
        </div>
      </div>
    </div>
  )
}
