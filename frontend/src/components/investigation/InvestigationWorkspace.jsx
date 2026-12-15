import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams } from 'react-router-dom'
import useInvestigationStore from '../../stores/investigationStore'
import Sidebar from './Sidebar'
import InspectorPanel from './InspectorPanel'
import WorkspaceToolbar from './WorkspaceToolbar'
import PlaybookProgressBar from './PlaybookProgressBar'
import KnowledgeGraph from '../graph/KnowledgeGraph'
import ContextMenu from '../graph/ContextMenu'
import PlaybooksModal from './PlaybooksModal'
import MapView from './MapView'
import TimelineView from './TimelineView'
import './InvestigationWorkspace.css'
import TerminalConsole from './TerminalConsole'

export default function InvestigationWorkspace() {
  const { id } = useParams()
  const {
    currentInvestigation, graphData, selectedNodeId, minConfidence, crossValidation, playbookProgress,
    fetchInvestigation, fetchGraphData, setSelectedNode, updateNodePosition, batchUpdateNodePositions, deleteNode, fetchAuditLogs, fetchActiveTasks, runTool
  } = useInvestigationStore()

  let filteredNodes = graphData.nodes.filter(n => (n.confidence ?? 1.0) >= minConfidence)
  let filteredNodeIds = new Set(filteredNodes.map(n => n.id))

  let filteredEdges = graphData.edges.filter(e => 
    filteredNodeIds.has(e.source_node_id) && 
    filteredNodeIds.has(e.target_node_id)
  )

  if (crossValidation) {
    const inDegree = {}
    filteredNodes.forEach(n => inDegree[n.id] = 0)
    filteredEdges.forEach(e => {
      if (inDegree[e.target_node_id] !== undefined) {
        inDegree[e.target_node_id]++
      }
    })

    filteredNodes = filteredNodes.filter(n => inDegree[n.id] !== 1)
    filteredNodeIds = new Set(filteredNodes.map(n => n.id))
    
    filteredEdges = filteredEdges.filter(e => 
      filteredNodeIds.has(e.source_node_id) && 
      filteredNodeIds.has(e.target_node_id)
    )
  }

  // DEBUG LOGS
  useEffect(() => {
    console.log("Filtering update! minConfidence:", minConfidence, "crossValidation:", crossValidation);
    console.log(`Original nodes: ${graphData.nodes.length}, Filtered nodes: ${filteredNodes.length}`);
    if (graphData.nodes.length > 0) {
      console.log("Sample node:", graphData.nodes[0]);
    }
  }, [minConfidence, crossValidation, graphData.nodes.length, filteredNodes.length])

  const [viewMode, setViewMode] = useState('graph') // 'graph' or 'map'
  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, nodeId: null })
  const [playbooksModalVisible, setPlaybooksModalVisible] = useState(false)
  const graphRef = useRef(null)

  useEffect(() => {
    fetchInvestigation(id)
    fetchGraphData(id)
    fetchAuditLogs(id)
    fetchActiveTasks(id)
  }, [id, fetchInvestigation, fetchGraphData, fetchAuditLogs, fetchActiveTasks])

  useEffect(() => {
    if (!id) return;

    let closedByCleanup = false
    let reconnectTimer = null
    let ws = null

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/${id}`;

      console.log(`Connecting to WebSocket: ${wsUrl}`);
      ws = new WebSocket(wsUrl);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          console.log("WebSocket event:", msg);

          const store = useInvestigationStore.getState();
          if (msg.type === 'NODE_ADDED') {
            store._onNodeAdded(msg.data);
          } else if (msg.type === 'EDGE_ADDED') {
            store._onEdgeAdded(msg.data);
          } else if (msg.type === 'NODE_DELETED') {
            store._onNodeDeleted(msg.data.node_id);
          } else if (msg.type === 'EDGE_DELETED') {
            store._onEdgeDeleted(msg.data.edge_id);
          } else if (msg.type === 'TOOL_STARTED') {
            console.info(`Tool ${msg.data.tool} started on node ${msg.data.target_node_id}`);
            store._addRunningTool(msg.data.tool, msg.data.target_node_id);
            store.fetchAuditLogs(id);
          } else if (msg.type === 'TOOL_COMPLETED') {
            store._removeRunningTool(msg.data.tool, msg.data.target_node_id);
            store.fetchAuditLogs(id);
            if (msg.data.status === 'success') {
              console.info(`Tool ${msg.data.tool} completed successfully`);
            } else {
              console.error(`Tool ${msg.data.tool} failed: ${msg.data.error}`);
              alert(`Execution of tool '${msg.data.tool}' failed: ${msg.data.error}`);
            }
          } else if (msg.type === 'tool_progress') {
            store._onToolProgress(msg.data);
          } else if (msg.type === 'PLAYBOOK_PROGRESS') {
            store._onPlaybookProgress(msg.data);
          }
        } catch (err) {
          console.error("Failed to process WS message:", err);
        }
      };

      ws.onerror = (err) => {
        console.error("WebSocket error:", err);
      };

      ws.onclose = () => {
        if (closedByCleanup) return
        console.log("WebSocket connection closed — reconnecting in 3s and refreshing graph state");
        // The connection can drop silently (backend restart, network blip) with no
        // visible sign to the user, leaving the graph frozen on stale data. Re-fetch
        // on reconnect so anything that happened while disconnected is caught up.
        reconnectTimer = setTimeout(() => {
          const store = useInvestigationStore.getState();
          store.fetchGraphData(id);
          store.fetchAuditLogs(id);
          connect();
        }, 3000)
      };
    };

    connect();

    return () => {
      closedByCleanup = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      if (ws) ws.close();
    };
  }, [id])

  const handleContextMenu = useCallback((info) => {
    setContextMenu({ visible: true, x: info.x, y: info.y, nodeId: info.nodeId, nodeType: info.nodeType })
  }, [])

  const handleContextMenuClose = useCallback(() => {
    setContextMenu({ visible: false, x: 0, y: 0, nodeId: null, nodeType: null })
  }, [])

  const handleContextMenuAction = useCallback((action, nodeId) => {
    setContextMenu({ visible: false, x: 0, y: 0, nodeId: null })

    switch (action) {
      case 'delete':
        if (currentInvestigation) deleteNode(currentInvestigation.id, nodeId)
        break
      case 'delete_cascade':
        if (currentInvestigation) deleteNode(currentInvestigation.id, nodeId, true)
        break
      case 'copy': {
        const node = filteredNodes.find(n => n.id === nodeId)
        if (node) navigator.clipboard.writeText(node.value || node.label)
        break
      }
      case 'run_maigret':
      case 'run_dorker':
      case 'run_pii_extractor': {
        const node = filteredNodes.find(n => n.id === nodeId)
        if (!node || !currentInvestigation) break
        
        setSelectedNode(nodeId)
        const toolName = action.replace('run_', '')
        
        runTool(toolName, node.id)
          .then(() => alert(`L'outil '${toolName}' a été lancé avec succès sur ${node.value} ! Les résultats s'afficheront sur le graphe.`))
          .catch(err => alert(`Erreur lors du lancement de ${toolName}: ${err.message || err}`))
        break
      }
      case 'analyze': {
        const node = filteredNodes.find(n => n.id === nodeId)
        if (!node) break
        setSelectedNode(nodeId)
        
        let aiMsg = `🤖 Analyse IA pour "${node.label}" :\n\n`
        if (node.node_type === 'email' || node.node_type === 'phone') {
          aiMsg += `• Type de nœud : ${node.node_type === 'email' ? 'Courriel' : 'Téléphone'}\n`
          aiMsg += `• Recommandation : Lancez une recherche 'Dork Search' pour trouver des mentions publiques ou des fuites associées.`
        } else if (node.node_type === 'username' || node.node_type === 'person') {
          aiMsg += `• Type de nœud : Nom d'utilisateur / Personne\n`
          aiMsg += `• Recommandation : Utilisez 'Maigret' pour cartographier la présence en ligne de ce pseudo à travers les réseaux sociaux.`
        } else if (node.node_type === 'social_profile' || node.node_type === 'url') {
          aiMsg += `• Type de nœud : Profil Social / Page Web\n`
          aiMsg += `• Recommandation : Lancez 'PII Extractor' pour extraire automatiquement les données personnelles mentionnées sur cette page.`
        } else {
          aiMsg += `• Type de nœud : ${node.node_type}\n`
          aiMsg += `• Valeur : ${node.value}\n`
          aiMsg += `• Recommandation : Corrélez manuellement cet élément avec le reste de l'enquête.`
        }
        alert(aiMsg)
        break
      }
      case 'edit': {
        setSelectedNode(nodeId)
        break
      }
      case 'select':
        setSelectedNode(nodeId)
        break
      default:
        console.log(`Action: ${action} on node: ${nodeId}`)
    }
  }, [currentInvestigation, filteredNodes, deleteNode, setSelectedNode, runTool])

  const handleZoomIn = useCallback(() => {
    if (graphRef.current?.zoomIn) graphRef.current.zoomIn()
  }, [])
  const handleZoomOut = useCallback(() => {
    if (graphRef.current?.zoomOut) graphRef.current.zoomOut()
  }, [])
  const handleResetView = useCallback(() => {
    if (graphRef.current?.resetView) graphRef.current.resetView()
  }, [])

  const handleAutoLayout = useCallback(() => {
    if (graphRef.current?.triggerAutoLayout) graphRef.current.triggerAutoLayout()
  }, [])

  const handleClearGraph = useCallback(() => {
    if (window.confirm('Voulez-vous supprimer toutes les entités du graphe ? (L\'enquête elle-même ne sera pas supprimée)')) {
      filteredNodes.forEach(n => deleteNode(currentInvestigation.id, n.id))
      setSelectedNode(null)
    }
  }, [filteredNodes, currentInvestigation, deleteNode, setSelectedNode])

  const handleExportReport = useCallback(async () => {
    if (!currentInvestigation) return
    try {
      const res = await fetch(`/api/investigations/${currentInvestigation.id}/report`)
      if (!res.ok) throw new Error('Failed to generate report')
      const data = await res.json()
      
      const blob = new Blob([data.markdown], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `OSINT_Report_${currentInvestigation.name.replace(/\s+/g, '_')}.md`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error(err)
      alert("Erreur lors de l'exportation du rapport.")
    }
  }, [currentInvestigation])

  return (
    <div className="investigation-workspace">
      <Sidebar />
      <div className="investigation-workspace-center">
        <WorkspaceToolbar
          investigationName={currentInvestigation?.name}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetView={handleResetView}
          onAutoLayout={handleAutoLayout}
          onClearGraph={handleClearGraph}
          onExportReport={handleExportReport}
          onOpenPlaybooks={() => setPlaybooksModalVisible(true)}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          nodeCount={filteredNodes.length}
          edgeCount={filteredEdges.length}
        />
        <PlaybookProgressBar progress={playbookProgress} />
        <div className="investigation-workspace-graph">
          {viewMode === 'graph' ? (
            <KnowledgeGraph
              ref={graphRef}
              nodes={filteredNodes}
              edges={filteredEdges}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNode}
              onNodePositionUpdate={updateNodePosition}
              onBatchNodePositionUpdate={batchUpdateNodePositions}
              onContextMenu={handleContextMenu}
            />
          ) : viewMode === 'map' ? (
            <MapView nodes={filteredNodes} />
          ) : (
            <TimelineView nodes={filteredNodes} />
          )}
        </div>
        <TerminalConsole />
      </div>
      <InspectorPanel />
      {contextMenu.visible && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          nodeId={contextMenu.nodeId}
          nodeType={contextMenu.nodeType}
          onClose={handleContextMenuClose}
          onAction={handleContextMenuAction}
        />
      )}
      {playbooksModalVisible && (
        <PlaybooksModal
          investigationId={id}
          selectedNode={filteredNodes.find(n => n.id === selectedNodeId)}
          onClose={() => setPlaybooksModalVisible(false)}
        />
      )}
    </div>
  )
}
