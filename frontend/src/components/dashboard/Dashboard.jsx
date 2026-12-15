import { useEffect, useState } from 'react'
import useInvestigationStore from '../../stores/investigationStore'
import InvestigationCard from './InvestigationCard'
import StatsCard from './StatsCard'
import CreateInvestigationModal from './CreateInvestigationModal'
import './Dashboard.css'

export default function Dashboard() {
  const { investigations, isLoading, fetchInvestigations } = useInvestigationStore()
  const [showCreateModal, setShowCreateModal] = useState(false)

  useEffect(() => {
    fetchInvestigations()
  }, [fetchInvestigations])

  const activeCount = investigations.filter(i => i.status === 'active').length
  const totalNodes = investigations.reduce((sum, i) => sum + (i.node_count || 0), 0)
  const totalEdges = investigations.reduce((sum, i) => sum + (i.edge_count || 0), 0)

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1 className="dashboard-title">Investigations</h1>
          <p className="dashboard-subtitle">Manage and explore your OSINT investigations</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
          ✨ New Investigation
        </button>
      </div>

      <div className="dashboard-stats">
        <StatsCard icon="📁" label="Total Investigations" value={investigations.length} accentColor="var(--color-primary)" />
        <StatsCard icon="🔥" label="Active" value={activeCount} accentColor="var(--color-success)" />
        <StatsCard icon="🔵" label="Nodes Tracked" value={totalNodes} accentColor="var(--color-info)" />
        <StatsCard icon="🔗" label="Edges Mapped" value={totalEdges} accentColor="var(--color-warning)" />
      </div>

      {isLoading && investigations.length === 0 ? (
        <div className="dashboard-grid">
          {[1, 2, 3].map(i => (
            <div key={i} className="investigation-card-skeleton loading-shimmer" />
          ))}
        </div>
      ) : investigations.length === 0 ? (
        <div className="dashboard-empty">
          <span className="dashboard-empty-icon">🔍</span>
          <h3>No investigations yet</h3>
          <p>Create your first investigation to start exploring OSINT data.</p>
          <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
            ✨ Create Investigation
          </button>
        </div>
      ) : (
        <div className="dashboard-grid">
          {investigations.map((inv, index) => (
            <InvestigationCard
              key={inv.id}
              investigation={inv}
              style={{ animationDelay: `${index * 80}ms` }}
            />
          ))}
        </div>
      )}

      <CreateInvestigationModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
      />
    </div>
  )
}
