import './PlaybookProgressBar.css'

export default function PlaybookProgressBar({ progress }) {
  if (!progress) return null

  const { message, step_index, total_steps, status } = progress
  const pct = total_steps > 0 ? Math.round((step_index / total_steps) * 100) : 0

  let barClass = 'playbook-progress-fill'
  if (status === 'completed') barClass += ' completed'
  if (status === 'error') barClass += ' error'

  return (
    <div className="playbook-progress-bar">
      <div className="playbook-progress-header">
        <span className="playbook-progress-label">
          {status === 'completed' ? '✅' : status === 'error' ? '⚠️' : '📚'} Playbook
          {total_steps > 0 && ` — Étape ${step_index}/${total_steps}`}
        </span>
        <span className="playbook-progress-message">{message}</span>
      </div>
      <div className="playbook-progress-track">
        <div className={barClass} style={{ width: `${Math.max(pct, 4)}%` }} />
      </div>
    </div>
  )
}
