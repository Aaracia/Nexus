import './GraphControls.css'

export default function GraphControls({
  onZoomIn,
  onZoomOut,
  onResetView,
  nodeCount,
  edgeCount,
}) {
  return (
    <div className="graph-controls">
      <button
        className="graph-controls-btn"
        onClick={onZoomIn}
        data-tooltip="Zoom In"
      >
        +
      </button>
      <button
        className="graph-controls-btn"
        onClick={onZoomOut}
        data-tooltip="Zoom Out"
      >
        −
      </button>
      <button
        className="graph-controls-btn"
        onClick={onResetView}
        data-tooltip="Reset View"
      >
        ⊙
      </button>
      <div className="graph-controls-divider" />
      <div className="graph-controls-stat">
        <span className="graph-controls-stat-dot" style={{ background: 'var(--color-primary)' }} />
        <span>{nodeCount} nodes</span>
      </div>
      <div className="graph-controls-stat">
        <span className="graph-controls-stat-dot" style={{ background: 'var(--color-accent)' }} />
        <span>{edgeCount} edges</span>
      </div>
    </div>
  )
}
