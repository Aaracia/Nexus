import './StatsCard.css'

export default function StatsCard({ icon, label, value, accentColor }) {
  return (
    <div className="stats-card" style={{ borderLeftColor: accentColor }}>
      <div className="stats-card-icon" style={{ background: `${accentColor}15` }}>
        <span>{icon}</span>
      </div>
      <div className="stats-card-content">
        <span className="stats-card-label">{label}</span>
        <span className="stats-card-value">{value}</span>
      </div>
    </div>
  )
}
