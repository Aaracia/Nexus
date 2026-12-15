import { useEffect, useRef, useState } from 'react'
import useInvestigationStore from '../../stores/investigationStore'
import './TerminalConsole.css'

const MIN_HEIGHT = 80
const MAX_HEIGHT = 600
const DEFAULT_HEIGHT = 200

export default function TerminalConsole() {
  const { auditLogs, runningTools } = useInvestigationStore()
  const [height, setHeight] = useState(DEFAULT_HEIGHT)
  const [collapsed, setCollapsed] = useState(false)
  const terminalEndRef = useRef(null)

  // Reverse logs to show oldest at top, newest at bottom (chronological order)
  const logs = [...auditLogs].reverse()

  useEffect(() => {
    // Auto-scroll to the bottom on new log arrival
    if (terminalEndRef.current && !collapsed) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [auditLogs, runningTools, collapsed])

  const handleResizeStart = (e) => {
    e.preventDefault()
    if (collapsed) return
    const startY = e.clientY
    const startHeight = height

    const onMouseMove = (ev) => {
      const delta = startY - ev.clientY
      const newHeight = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, startHeight + delta))
      setHeight(newHeight)
    }
    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }

  // Build terminal line display mapping
  const renderLogLines = () => {
    const lines = []

    // Print welcome line
    lines.push(
      <div key="welcome" className="terminal-line system">
        [SYS] Nexus Terminal Console [Version 1.0.0] - Ready for investigations
      </div>
    )

    logs.forEach((log) => {
      let details = {}
      try {
        details = JSON.parse(log.details_json)
      } catch {}

      const timestamp = new Date(log.created_at).toLocaleTimeString()

      if (log.event_type === 'INVESTIGATION_CREATED') {
        lines.push(
          <div key={`inv_${log.id}`} className="terminal-line system">
            [{timestamp}] [SYS] Created investigation targeting: {details.target}
          </div>
        )
      } else if (log.event_type === 'NODE_ADDED') {
        lines.push(
          <div key={`node_${log.id}`} className="terminal-line info">
            [{timestamp}] [INFO] Added manual node of type [{details.node_type}] labelled "{details.label}"
          </div>
        )
      } else if (log.event_type === 'EDGE_ADDED') {
        lines.push(
          <div key={`edge_${log.id}`} className="terminal-line info">
            [{timestamp}] [INFO] Created relationship [{details.relationship}] between nodes
          </div>
        )
      } if (log.event_type === 'TOOL_STARTED' || log.event_type === 'TOOL_EXECUTED' || log.event_type === 'TOOL_FAILED') {
        const toolMap = {
          maigret: 'soxoj/maigret:latest',
          dorker: 'python native (ddgs)',
          pii_extractor: 'python native (presidio)',
        }
        const imgName = toolMap[details.tool] || `osint-${details.tool}`
        const cmdArgs = details.target_value || 'target'

        if (log.event_type === 'TOOL_STARTED' || details.status === 'success') {
          lines.push(
            <div key={`cmd_${log.id}`} className="terminal-line command">
              nexus:~$ {details.tool !== 'maigret' ? `python ${details.tool}.py` : `docker run --rm -it ${imgName}`} {cmdArgs}
            </div>
          )
        }

        if (log.event_type === 'TOOL_EXECUTED') {
          lines.push(
            <div key={`exec_${log.id}`} className="terminal-line success">
              [{timestamp}] [SUCCESS] Tool '{details.tool}' executed successfully in {details.duration_seconds?.toFixed(2)}s.
              Found {details.findings_count} findings (+{details.nodes_added} new nodes mapped).
            </div>
          )
        } else if (log.event_type === 'TOOL_FAILED') {
          lines.push(
            <div key={`fail_cmd_${log.id}`} className="terminal-line command">
              nexus:~$ {details.tool !== 'maigret' ? `python ${details.tool}.py` : `docker run --rm -it ${imgName}`} {cmdArgs}
            </div>
          )
          lines.push(
            <div key={`fail_${log.id}`} className="terminal-line danger">
              [{timestamp}] [ERROR] Tool '{details.tool}' failed. Details: {details.error}
            </div>
          )
        }
      }
    })

    // Display currently running tools
    runningTools.forEach((t, i) => {
      const toolMap = {
        maigret: 'soxoj/maigret:latest',
        dorker: 'python native (ddgs)',
        pii_extractor: 'python native (presidio)',
      }
      const imgName = toolMap[t.tool] || `osint-${t.tool}`
      
      lines.push(
        <div key={`running_cmd_${i}`} className="terminal-line command">
          nexus:~$ {t.tool !== 'maigret' ? `python ${t.tool}.py` : `docker run --rm -it ${imgName}`} [scanning...]
        </div>
      )
      lines.push(
        <div key={`running_${i}`} className="terminal-line warning pulse-text">
          [*] [RUNNING] Tool '{t.tool}' is active.
        </div>
      )
      if (t.latestMessage) {
        lines.push(
          <div key={`stream_${i}`} className="terminal-line info" style={{ marginLeft: '16px', opacity: 0.9 }}>
            ↳ {t.latestMessage}
          </div>
        )
      } else {
        lines.push(
          <div key={`fetch_${i}`} className="terminal-line info" style={{ marginLeft: '16px', opacity: 0.9 }}>
            ↳ Fetching stdout...
          </div>
        )
      }
    })

    return lines
  }

  return (
    <div className="terminal-console" style={{ height: collapsed ? 32 : height }}>
      <div
        className={`terminal-resize-handle ${collapsed ? 'disabled' : ''}`}
        onMouseDown={handleResizeStart}
      />
      <div className="terminal-header">
        <div className="terminal-title">🖥️ Nexus Developer Console</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div className="terminal-status">
            <span className="terminal-dot green" />
            <span>Docker Daemon: CONNECTED</span>
          </div>
          <div className="terminal-controls" style={{ display: 'flex', gap: '8px' }}>
            <button className="terminal-control-btn" onClick={() => setCollapsed(!collapsed)} title={collapsed ? 'Expand' : 'Minimize'} style={{ background: 'transparent', border: 'none', color: '#565f89', cursor: 'pointer', fontSize: '0.8rem', padding: '0 4px' }}>
              {collapsed ? '▲' : '▼'}
            </button>
          </div>
        </div>
      </div>
      {!collapsed && (
        <div className="terminal-body">
          {renderLogLines()}
          <div ref={terminalEndRef} />
        </div>
      )}
    </div>
  )
}
