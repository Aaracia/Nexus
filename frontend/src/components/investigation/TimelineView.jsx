import './TimelineView.css'

export default function TimelineView({ nodes }) {
  // Extract events from nodes
  const events = []

  nodes.forEach(n => {
    let meta = {}
    try {
      meta = typeof n.metadata_json === 'string' ? JSON.parse(n.metadata_json) : (n.metadata_json || {})
    } catch (e) {
      // ignore
    }

    // 1. Check for specific timestamps in metadata (e.g. wayback captures)
    if (meta.timestamp) {
      // Assuming YYYYMMDDHHMMSS format for wayback
      let dateStr = meta.timestamp
      if (dateStr.length === 14) {
        dateStr = `${dateStr.slice(0,4)}-${dateStr.slice(4,6)}-${dateStr.slice(6,8)}T${dateStr.slice(8,10)}:${dateStr.slice(10,12)}:${dateStr.slice(12,14)}Z`
      }
      events.push({
        id: `${n.id}-meta`,
        date: new Date(dateStr),
        title: n.value,
        type: n.node_type,
        source: n.source_tool,
        description: 'Capture détectée (Wayback/Archive)'
      })
    }

    // 2. Add the creation date of the node in the investigation as a fallback event
    // if no specific historical date is found, or just to track when we found it.
    if (n.created_at) {
      events.push({
        id: `${n.id}-creation`,
        date: new Date(n.created_at),
        title: n.value,
        type: n.node_type,
        source: n.source_tool,
        description: 'Découvert lors de l\'investigation'
      })
    }
  })

  // Sort events chronologically (oldest first)
  events.sort((a, b) => a.date - b.date)

  if (events.length === 0) {
    return (
      <div className="timeline-view-empty">
        <p>Aucun événement temporel détecté.</p>
      </div>
    )
  }

  return (
    <div className="timeline-view-container">
      <div className="timeline">
        {events.map((ev, index) => (
          <div key={ev.id} className="timeline-item">
            <div className="timeline-dot"></div>
            <div className="timeline-content">
              <div className="timeline-date">
                {ev.date.toLocaleString('fr-FR', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </div>
              <div className="timeline-header">
                <span className={`node-badge badge-${ev.type}`}>{ev.type}</span>
                <strong className="timeline-title">{ev.title}</strong>
              </div>
              <div className="timeline-body">
                <span className="timeline-desc">{ev.description}</span>
                <span className="timeline-source">via {ev.source}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
