import { useState, useEffect } from 'react'
import useInvestigationStore from '../../stores/investigationStore'
import { NODE_ICONS, getNodeTypeLabel, NODE_COLORS } from '../../utils/graphHelpers'
import './InspectorPanel.css'

export default function InspectorPanel() {
  const {
    currentInvestigation,
    graphData,
    selectedNodeId,
    setSelectedNode,
    deleteNode,
    runTool,
    runningTools,
  } = useInvestigationStore()

  // Find the selected node object
  const node = graphData.nodes.find(n => n.id === selectedNodeId)

  // Local storage based note editor
  const [note, setNote] = useState('')

  useEffect(() => {
    if (selectedNodeId) {
      const savedNote = localStorage.getItem(`note_node_${selectedNodeId}`) || ''
      setNote(savedNote)
    }
  }, [selectedNodeId])

  const handleNoteChange = (e) => {
    setNote(e.target.value)
    if (selectedNodeId) {
      localStorage.setItem(`note_node_${selectedNodeId}`, e.target.value)
    }
  }

  const metadata = (() => {
    try { return JSON.parse(node?.metadata_json || '{}') } catch { return {} }
  })()
  const hasProvenance = node && (metadata.source || metadata.query || metadata.snippet || node.source_tool)

  if (!selectedNodeId || !node) {
    return (
      <aside className="inspector-panel empty">
        <div className="inspector-empty-container">
          <span className="inspector-empty-icon">🔍</span>
          <p className="inspector-empty-text">
            Sélectionnez une entité sur le graphe pour inspecter ses détails, rédiger des notes et lancer des outils OSINT.
          </p>
        </div>
      </aside>
    )
  }

  const icon = NODE_ICONS[node.node_type] || '🔍'
  const color = NODE_COLORS[node.node_type] || '#fff'

  const handleCopyValue = () => {
    navigator.clipboard.writeText(node.value || node.label)
    alert('Valeur copiée dans le presse-papier !')
  }

  const handleDeleteNode = () => {
    if (window.confirm('Voulez-vous vraiment supprimer cette entité et ses relations ?')) {
      deleteNode(currentInvestigation.id, node.id)
      setSelectedNode(null)
    }
  }

  // Get list of active transforms (tools) for this node type
  const getAvailableTools = () => {
    const type = node.node_type
    const list = []
    if (type === 'username' || type === 'person') {
      list.push({ id: 'maigret', label: 'Maigret', icon: '🔎', desc: 'Recherche de comptes sur plus de 3000 sites' })
      list.push({ id: 'dorker', label: 'Dork Search', icon: '🦆', desc: 'Recherche de mentions et fuites via DuckDuckGo' })
    } else if (type === 'email' || type === 'phone') {
      list.push({ id: 'dorker', label: 'Dork Search', icon: '🦆', desc: 'Recherche de mentions et fuites via DuckDuckGo' })
    } else if (type === 'url' || type === 'social_profile') {
      list.push({ id: 'pii_extractor', label: 'Presidio PII Extractor', icon: '🧬', desc: 'Extraction intelligente de données (Email, Téléphone, Lieu, Nom)' })
    }
    return list
  }

  const tools = getAvailableTools()

  const handleRunTool = (toolId) => {
    runTool(toolId, node.id)
      .then(() => {
        // Success queued message
      })
      .catch(err => {
        alert(`Erreur lors du lancement de ${toolId}: ${err.message || err}`)
      })
  }

  const handleRunAllTools = () => {
    tools.forEach(t => handleRunTool(t.id))
  }

  const isToolRunning = (toolId) => {
    return runningTools.some(t => t.tool === toolId && t.target_node_id === node.id)
  }

  return (
    <aside className="inspector-panel">
      {/* ── HEADER ── */}
      <div className="inspector-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="inspector-node-badge" style={{ background: `${color}15`, color, border: `1px solid ${color}35` }}>
            <span>{icon}</span>
            <span>{getNodeTypeLabel(node.node_type)}</span>
          </div>
          <button className="inspector-close-btn" onClick={() => setSelectedNode(null)}>✕</button>
        </div>
        <h2 className="inspector-node-label">{node.label}</h2>
        
        <div className="inspector-value-container">
          <div className="inspector-value-text">{node.value}</div>
          <button className="btn btn-ghost btn-sm" onClick={handleCopyValue} title="Copier la valeur">📋</button>
        </div>
      </div>

      {/* ── PROVENANCE ── */}
      {hasProvenance && (() => {
        const tool = node.source_tool || metadata.source || ''

        // Build a human-readable explanation for WHY this node appeared
        const buildExplanation = () => {
          const val = node.value || node.label

          if (tool === 'dorker') {
            const query = metadata.query || ''
            const keywords = metadata.matched_keywords || []
            const score = metadata.relevance_score
            let base = `Ce nœud est apparu lors d'une recherche DuckDuckGo.`
            if (query) {
              base += ` La requête "${query}" a retourné une page contenant ce résultat.`
            }
            if (keywords.length > 0) {
              base += ` Les mots-clés "${keywords.join('", "')}" ont été retrouvés dans le contenu de la page, confirmant le lien avec votre cible.`
            }
            if (score !== undefined) {
              base += ` Score de pertinence : ${score}/5.`
            }
            return base
          }

          if (tool === 'maigret') {
            return `Ce profil social a été trouvé par Maigret. L'outil a vérifié l'existence du pseudo "${node.value?.split('/').pop() || node.label}" sur plus de 3000 plateformes et a obtenu une réponse valide sur cette URL.`
          }

          if (tool === 'pii_extractor') {
            return `Cette donnée a été extraite automatiquement par Presidio (analyse NLP) à partir du contenu textuel d'une page web ou d'un profil social visité.`
          }

          if (!tool || tool === 'manual') {
            return `Ce nœud a été ajouté manuellement à l'investigation.`
          }

          return `Ce nœud a été découvert par l'outil "${tool}".`
        }

        const explanation = buildExplanation()

        return (
          <div className="inspector-section provenance-section">
            <div className="inspector-section-title">🔎 Pourquoi ce nœud ?</div>

            {/* Source badge */}
            <div className="provenance-source-badge">
              {tool === 'dorker' ? '🦆 Dorker (DuckDuckGo)' :
               tool === 'maigret' ? '🕵️ Maigret' :
               tool === 'pii_extractor' ? '🧬 PII Extractor' :
               '✋ Manuel'}
            </div>

            {/* Plain-language explanation */}
            <p className="provenance-explanation">{explanation}</p>

            {/* Matched keywords (as tags) */}
            {metadata.matched_keywords && metadata.matched_keywords.length > 0 && (
              <div className="provenance-detail">
                <span className="provenance-label">Mots-clés confirmés :</span>
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {metadata.matched_keywords.map(k => (
                    <span key={k} className="provenance-keyword">{k}</span>
                  ))}
                </span>
              </div>
            )}

            {/* AI score if exists */}
            {(metadata.ai_score !== undefined || metadata.relevance_score !== undefined) && (
              <div className="provenance-detail">
                <span className="provenance-label">Score IA :</span>
                <span style={{ color: (metadata.ai_score || 0) >= 0.65 ? '#9ece6a' : (metadata.ai_score || 0) >= 0.40 ? '#e0af68' : '#f7768e', fontWeight: 600, fontSize: '0.75rem' }}>
                  {metadata.ai_score !== undefined
                    ? `${(metadata.ai_score * 100).toFixed(0)}% de pertinence`
                    : `${metadata.relevance_score}/5`}
                </span>
              </div>
            )}

            {/* Query as detail (collapsible-style) */}
            {metadata.query && (
              <details className="provenance-details-block">
                <summary className="provenance-summary">Voir la requête utilisée</summary>
                <code className="provenance-code">{metadata.query}</code>
              </details>
            )}
          </div>
        )
      })()}


      {/* ── TRANSFORMS (OSINT TOOLS) ── */}
      <div className="inspector-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div className="inspector-section-title" style={{ margin: 0 }}>Transforms (Outils OSINT)</div>
          {tools.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={handleRunAllTools} style={{ fontSize: '0.6875rem', padding: '2px 6px' }}>
              ⚡ Tout lancer
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {tools.length === 0 ? (
            <div className="inspector-empty-text" style={{ padding: '8px 0' }}>
              Aucun transform automatisé disponible pour ce type.
            </div>
          ) : (
            tools.map(t => {
              const active = isToolRunning(t.id)
              return (
                <div key={t.id} className="transform-item">
                  <div className="transform-info">
                    <div className="transform-name">
                      {t.icon} {t.label}
                    </div>
                    <div className="transform-desc">{t.desc}</div>
                  </div>
                  <button 
                    className={`btn ${active ? 'btn-ghost' : 'btn-primary'} btn-sm`}
                    disabled={active}
                    onClick={() => handleRunTool(t.id)}
                    style={{ minWidth: '80px' }}
                  >
                    {active ? (
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span className="spinner-indicator" style={{ width: 10, height: 10 }} />
                        Runs
                      </span>
                    ) : (
                      'Lancer'
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* ── PASSIVE OSINT SHORTCUTS ── */}
      {(node.node_type === 'email' || node.node_type === 'username') && (
        <div className="inspector-section">
          <div className="inspector-section-title">🔍 Raccourcis OSINT Passifs</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {node.node_type === 'email' && (
              <a
                href={`https://www.google.com/search?q=intext:"${node.value}"`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost btn-sm passive-link"
              >
                💬 Google : Mentions de l'email
              </a>
            )}
            {node.node_type === 'username' && (
              <>
                <a
                  href={`https://www.google.com/search?q=intext:"${node.value}"`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm passive-link"
                >
                  🏷️ Google : Mentions du pseudo
                </a>
                <a
                  href={`https://www.google.com/search?q=site:instagram.com+OR+site:twitter.com+OR+site:linkedin.com+"${node.value}"`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm passive-link"
                >
                  📱 Google : Profils sociaux
                </a>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── NOTES EDITOR ── */}
      <div className="inspector-section">
        <div className="inspector-section-title">📝 Notes d'Investigation</div>
        <textarea
          className="inspector-notes-textarea"
          placeholder="Rédigez vos notes, hypothèses ou conclusions sur cette entité..."
          value={note}
          onChange={handleNoteChange}
        />
      </div>

      {/* ── DANGER ZONE ── */}
      <div className="inspector-section" style={{ borderBottom: 'none', marginTop: 'auto' }}>
        <button className="btn btn-danger" style={{ width: '100%' }} onClick={handleDeleteNode}>
          🗑️ Supprimer de la mission
        </button>
      </div>
    </aside>
  )
}
