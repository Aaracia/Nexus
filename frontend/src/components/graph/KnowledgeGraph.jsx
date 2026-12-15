import { useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react'
import {
  NODE_COLORS,
  NODE_ICONS,
  calculateBezierControlPoints,
  getBezierMidpoint,
  getBezierEndAngle,
} from '../../utils/graphHelpers'
import './KnowledgeGraph.css'

/* ═══════════════════════════════════════════════════════════════
   IMAGE CACHE FOR LOGOS
   ═══════════════════════════════════════════════════════════════ */
const iconCache = new Map();

function getPlatformIcon(platform, onLoaded) {
  if (!platform) return null;
  const cleanPlatform = platform.toLowerCase().trim();
  if (iconCache.has(cleanPlatform)) {
    return iconCache.get(cleanPlatform);
  }
  const img = new Image();
  img.crossOrigin = 'anonymous'; // Important for canvas
  img.src = `https://icon.horse/icon/${cleanPlatform}.com`;
  
  img.onload = () => {
    iconCache.set(cleanPlatform, img);
    if (onLoaded) onLoaded();
  };
  
  img.onerror = () => {
    iconCache.set(cleanPlatform, null); // Don't try again if it fails
    if (onLoaded) onLoaded();
  };
  
  iconCache.set(cleanPlatform, 'loading');
  return 'loading';
}

const NODE_RADIUS = 20 // 40px diameter circle
const GRID_SIZE = 30
const MIN_SCALE = 0.2
const MAX_SCALE = 4.0
const MINIMAP_W = 160
const MINIMAP_H = 110

const KnowledgeGraph = forwardRef(function KnowledgeGraph(
  { nodes, edges, selectedNodeId, onSelectNode, onNodePositionUpdate, onBatchNodePositionUpdate, onContextMenu },
  ref
) {
  const canvasRef = useRef(null)
  const minimapCanvasRef = useRef(null)
  const containerRef = useRef(null)
  const animFrameRef = useRef(null)

  const stateRef = useRef({
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    isDraggingNode: false,
    dragNodeId: null,
    dragNodeStartX: 0,
    dragNodeStartY: 0,
    isPanning: false,
    panStartX: 0,
    panStartY: 0,
    panStartOffsetX: 0,
    panStartOffsetY: 0,
    hoveredNodeId: null,
    width: 0,
    height: 0,
    mouseX: 0,
    mouseY: 0,
    needsRedraw: true,
  })

  const nodesRef = useRef(nodes)
  const edgesRef = useRef(edges)
  const selectedRef = useRef(selectedNodeId)

  useEffect(() => { nodesRef.current = nodes; stateRef.current.needsRedraw = true; }, [nodes])
  useEffect(() => { edgesRef.current = edges; stateRef.current.needsRedraw = true; }, [edges])
  useEffect(() => { selectedRef.current = selectedNodeId; stateRef.current.needsRedraw = true; }, [selectedNodeId])

  // ── Convert screen coords to world ──
  const screenToWorld = useCallback((sx, sy) => {
    const s = stateRef.current
    return {
      x: (sx - s.offsetX) / s.scale,
      y: (sy - s.offsetY) / s.scale,
    }
  }, [])

  // ── Hit test: find circular node at world position ──
  const findNodeAt = useCallback((worldX, worldY) => {
    const ns = nodesRef.current
    for (let i = ns.length - 1; i >= 0; i--) {
      const n = ns[i]
      const dx = worldX - n.x
      const dy = worldY - n.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      
      // Hit test radius includes a bit of padding for easier selection
      if (dist <= NODE_RADIUS + 12) {
        return n
      }
    }
    return null
  }, [])

  // ── Force-Directed Auto-Layout Simulation ──
  const triggerAutoLayout = useCallback(() => {
    const ns = [...nodesRef.current]
    const es = edgesRef.current
    if (ns.length === 0) return

    const k = 130 // Optimal distance between nodes
    const temp = 60 // Initial temperature
    const iterations = ns.length > 500 ? 40 : 150

    // Initialize positions randomly if they are stacked at (0, 0)
    ns.forEach((n) => {
      if (n.x === 0 && n.y === 0) {
        n.x = (Math.random() - 0.5) * 200
        n.y = (Math.random() - 0.5) * 200
      }
    })

    const nodeMap = {}
    ns.forEach(n => { nodeMap[n.id] = n })

    for (let step = 0; step < iterations; step++) {
      const disp = {}
      ns.forEach(n => { disp[n.id] = { x: 0, y: 0 } })

      // 1. Repulsive forces between all nodes
      for (let i = 0; i < ns.length; i++) {
        const u = ns[i]
        for (let j = i + 1; j < ns.length; j++) {
          const v = ns[j]
          const dx = u.x - v.x
          const dy = u.y - v.y
          const distSq = dx * dx + dy * dy || 1
          
          if (distSq < 160000) { // Limit repulsion radius for performance (400^2)
            const dist = Math.sqrt(distSq)
            const force = (k * k) / dist
            const fx = (dx / dist) * force
            const fy = (dy / dist) * force
            
            disp[u.id].x += fx
            disp[u.id].y += fy
            disp[v.id].x -= fx
            disp[v.id].y -= fy
          }
        }
      }

      // 2. Attractive forces along relationships
      es.forEach(e => {
        const u = nodeMap[e.source_node_id]
        const v = nodeMap[e.target_node_id]
        if (!u || !v) return
        const dx = u.x - v.x
        const dy = u.y - v.y
        const dist = Math.sqrt(dx * dx + dy * dy) || 1
        
        const force = (dist * dist) / k
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force
        
        disp[u.id].x -= fx
        disp[u.id].y -= fy
        disp[v.id].x += fx
        disp[v.id].y += fy
      })

      // 3. Central gravity force (keep graph centered)
      ns.forEach(u => {
        const dist = Math.sqrt(u.x * u.x + u.y * u.y) || 1
        const gravity = 0.08 * dist
        disp[u.id].x -= (u.x / dist) * gravity
        disp[u.id].y -= (u.y / dist) * gravity
      })

      // 4. Update positions & cool temperature
      const t = temp * (1 - step / iterations)
      ns.forEach(u => {
        const dx = disp[u.id].x
        const dy = disp[u.id].y
        const dist = Math.sqrt(dx * dx + dy * dy) || 1
        const capped = Math.min(dist, t)
        
        u.x += (dx / dist) * capped
        u.y += (dy / dist) * capped
      })
    }

    // 5. Save updated positions in store
    if (onBatchNodePositionUpdate) {
      const positions = ns.map(n => ({
        id: n.id,
        x: Math.round(n.x),
        y: Math.round(n.y)
      }))
      onBatchNodePositionUpdate(positions)
    } else {
      ns.forEach(n => {
        if (onNodePositionUpdate) {
          onNodePositionUpdate(n.id, Math.round(n.x), Math.round(n.y))
        }
      })
    }
  }, [onNodePositionUpdate, onBatchNodePositionUpdate])

  // Expose API via ref
  useImperativeHandle(ref, () => ({
    zoomIn: () => {
      const s = stateRef.current
      s.scale = Math.min(s.scale * 1.25, MAX_SCALE)
      s.needsRedraw = true
    },
    zoomOut: () => {
      const s = stateRef.current
      s.scale = Math.max(s.scale / 1.25, MIN_SCALE)
      s.needsRedraw = true
    },
    resetView: () => {
      const s = stateRef.current
      s.scale = 1
      s.offsetX = s.width / 2
      s.offsetY = s.height / 2
      s.needsRedraw = true
    },
    triggerAutoLayout,
  }))

  // ── Main drawing loop ──
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const s = stateRef.current
    if (!s.needsRedraw) {
      animFrameRef.current = requestAnimationFrame(draw)
      return
    }
    s.needsRedraw = false

    const ctx = canvas.getContext('2d')
    const dpr = window.devicePixelRatio || 1
    const W = s.width
    const H = s.height

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    // 1. Background dark gradient
    ctx.fillStyle = '#06060f'
    ctx.fillRect(0, 0, W, H)

    // 2. Grid points
    const gridGap = GRID_SIZE * s.scale
    const startX = s.offsetX % gridGap
    const startY = s.offsetY % gridGap
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)'
    for (let x = startX; x < W; x += gridGap) {
      for (let y = startY; y < H; y += gridGap) {
        ctx.beginPath()
        ctx.arc(x, y, 0.8, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    ctx.save()
    ctx.translate(s.offsetX, s.offsetY)
    ctx.scale(s.scale, s.scale)

    const currentNodes = nodesRef.current
    const currentEdges = edgesRef.current
    const selected = selectedRef.current

    const nodeMap = {}
    currentNodes.forEach((n) => { nodeMap[n.id] = n })

    const useLOD = s.scale < 0.6 || (currentNodes.length > 500 && s.scale < 1.0);

    // 3. Draw curved edges
    currentEdges.forEach((edge) => {
      const src = nodeMap[edge.source_node_id]
      const tgt = nodeMap[edge.target_node_id]
      if (!src || !tgt) return

      const [cp1x, cp1y, cp2x, cp2y] = calculateBezierControlPoints(
        src.x, src.y, tgt.x, tgt.y
      )

      const srcColor = NODE_COLORS[src.node_type] || '#94a3b8'
      const tgtColor = NODE_COLORS[tgt.node_type] || '#94a3b8'

      if (useLOD) {
        ctx.save()
        ctx.strokeStyle = srcColor
        ctx.globalAlpha = 0.3
        ctx.lineWidth = 0.8
        ctx.beginPath()
        ctx.moveTo(src.x, src.y)
        ctx.lineTo(tgt.x, tgt.y)
        ctx.stroke()
        ctx.restore()
        return // Skip bezier curves, shadows, arrows, and labels
      }

      // Edge shadow glow
      ctx.save()
      ctx.shadowColor = srcColor
      ctx.shadowBlur = 6
      ctx.globalAlpha = 0.22

      const grad = ctx.createLinearGradient(src.x, src.y, tgt.x, tgt.y)
      grad.addColorStop(0, srcColor)
      grad.addColorStop(1, tgtColor)
      ctx.strokeStyle = grad
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(src.x, src.y)
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, tgt.x, tgt.y)
      ctx.stroke()
      ctx.restore()

      // Primary solid line
      ctx.save()
      ctx.globalAlpha = 0.65
      ctx.strokeStyle = grad
      ctx.lineWidth = 1.3
      ctx.beginPath()
      ctx.moveTo(src.x, src.y)
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, tgt.x, tgt.y)
      ctx.stroke()
      ctx.restore()

      // Arrow tip pointing to node boundary
      const angle = getBezierEndAngle(cp2x, cp2y, tgt.x, tgt.y)
      const arrowLen = 8
      const ax = tgt.x - Math.cos(angle) * (NODE_RADIUS + 3)
      const ay = tgt.y - Math.sin(angle) * (NODE_RADIUS + 3)

      ctx.save()
      ctx.fillStyle = tgtColor
      ctx.globalAlpha = 0.75
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(
        ax - arrowLen * Math.cos(angle - Math.PI / 6),
        ay - arrowLen * Math.sin(angle - Math.PI / 6)
      )
      ctx.lineTo(
        ax - arrowLen * Math.cos(angle + Math.PI / 6),
        ay - arrowLen * Math.sin(angle + Math.PI / 6)
      )
      ctx.closePath()
      ctx.fill()
      ctx.restore()

      // Curved Edge Label
      const labelText = edge.label || edge.relationship || ''
      if (labelText) {
        const mid = getBezierMidpoint(src.x, src.y, cp1x, cp1y, cp2x, cp2y, tgt.x, tgt.y)
        ctx.save()
        ctx.font = '500 8px Inter, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const tw = ctx.measureText(labelText).width + 6
        ctx.fillStyle = 'rgba(6, 6, 15, 0.9)'
        ctx.beginPath()
        ctx.roundRect(mid.x - tw / 2, mid.y - 7, tw, 14, 3)
        ctx.fill()
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
        ctx.lineWidth = 0.5
        ctx.stroke()
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)'
        ctx.fillText(labelText, mid.x, mid.y)
        ctx.restore()
      }
    })

    // 4. Draw circular entity nodes
    currentNodes.forEach((node) => {
      const isSelected = node.id === selected
      const isHovered = node.id === s.hoveredNodeId
      const color = NODE_COLORS[node.node_type] || '#94a3b8'
      const icon = NODE_ICONS[node.node_type] || '❓'

      if (useLOD && !isSelected && !isHovered) {
        ctx.save()
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(node.x, node.y, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
        return // Skip complex rendering
      }

      // Selected / Hovered glow outer rings
      if (isSelected || isHovered) {
        ctx.save()
        ctx.shadowColor = color
        ctx.shadowBlur = isSelected ? 18 : 10
        ctx.strokeStyle = color
        ctx.lineWidth = isSelected ? 2 : 1
        ctx.beginPath()
        ctx.arc(node.x, node.y, NODE_RADIUS + 3, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // Node Body Circle
      ctx.save()
      ctx.fillStyle = '#0d0d1a'
      ctx.strokeStyle = isSelected ? '#ffffff' : color
      ctx.lineWidth = isSelected ? 2.5 : 1.5
      ctx.beginPath()
      ctx.arc(node.x, node.y, NODE_RADIUS, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()

      // Node Icon centered
      ctx.save()
      let platformMetadata = null;
      try {
        platformMetadata = typeof node.metadata_json === 'string' ? JSON.parse(node.metadata_json) : (node.metadata_json || {});
      } catch (e) {}

      const platform = platformMetadata?.platform;

      if (node.node_type === 'social_profile' && platform) {
        const img = getPlatformIcon(platform, () => { s.needsRedraw = true; });
        if (img && img !== 'loading') {
          // Draw image
          const size = 18;
          ctx.beginPath();
          ctx.arc(node.x, node.y, size/2, 0, Math.PI * 2);
          ctx.clip(); // clip to circle
          ctx.drawImage(img, node.x - size/2, node.y - size/2, size, size);
        } else {
          // Fallback while loading or if no icon
          ctx.font = '16px sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(icon, node.x, node.y + 0.5)
        }
      } else {
        ctx.font = '16px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(icon, node.x, node.y + 0.5)
      }
      ctx.restore()

      // Node Label underneath entity
      ctx.save()
      ctx.font = '500 10px Inter, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'

      let labelText = node.label || ''
      const maxW = 100
      if (ctx.measureText(labelText).width > maxW) {
        while (ctx.measureText(labelText + '…').width > maxW && labelText.length > 0) {
          labelText = labelText.slice(0, -1)
        }
        labelText += '…'
      }

      const labelY = node.y + NODE_RADIUS + 8
      const tw = ctx.measureText(labelText).width + 8
      
      // Draw background pill behind text for legibility
      ctx.fillStyle = 'rgba(6, 6, 15, 0.75)'
      ctx.beginPath()
      ctx.roundRect(node.x - tw / 2, labelY - 2, tw, 14, 3)
      ctx.fill()

      // Draw label text
      ctx.fillStyle = isSelected ? '#ffffff' : isHovered ? '#e2e8f0' : '#a9b1d6'
      ctx.fillText(labelText, node.x, labelY)
      ctx.restore()
    })

    ctx.restore()

    // 5. Draw Minimap overlay
    const minimapCanvas = minimapCanvasRef.current
    if (minimapCanvas && currentNodes.length > 0) {
      const mCtx = minimapCanvas.getContext('2d')
      mCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      mCtx.clearRect(0, 0, MINIMAP_W, MINIMAP_H)

      mCtx.fillStyle = 'rgba(13, 13, 26, 0.9)'
      mCtx.fillRect(0, 0, MINIMAP_W, MINIMAP_H)

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      currentNodes.forEach((n) => {
        minX = Math.min(minX, n.x)
        minY = Math.min(minY, n.y)
        maxX = Math.max(maxX, n.x)
        maxY = Math.max(maxY, n.y)
      })
      const pad = 120
      minX -= pad; minY -= pad; maxX += pad; maxY += pad
      const rangeX = maxX - minX || 1
      const rangeY = maxY - minY || 1
      const mScale = Math.min(MINIMAP_W / rangeX, MINIMAP_H / rangeY)

      // Minimap Edges
      currentEdges.forEach((edge) => {
        const src = nodeMap[edge.source_node_id]
        const tgt = nodeMap[edge.target_node_id]
        if (!src || !tgt) return
        const sx2 = (src.x - minX) * mScale + (MINIMAP_W - rangeX * mScale) / 2
        const sy2 = (src.y - minY) * mScale + (MINIMAP_H - rangeY * mScale) / 2
        const tx2 = (tgt.x - minX) * mScale + (MINIMAP_W - rangeX * mScale) / 2
        const ty2 = (tgt.y - minY) * mScale + (MINIMAP_H - rangeY * mScale) / 2
        mCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)'
        mCtx.lineWidth = 0.5
        mCtx.beginPath()
        mCtx.moveTo(sx2, sy2)
        mCtx.lineTo(tx2, ty2)
        mCtx.stroke()
      })

      // Minimap Nodes
      currentNodes.forEach((n) => {
        const mx = (n.x - minX) * mScale + (MINIMAP_W - rangeX * mScale) / 2
        const my = (n.y - minY) * mScale + (MINIMAP_H - rangeY * mScale) / 2
        const nodeColor = NODE_COLORS[n.node_type] || '#94a3b8'
        mCtx.fillStyle = n.id === selected ? '#ffffff' : nodeColor
        mCtx.beginPath()
        mCtx.arc(mx, my, n.id === selected ? 2.5 : 1.5, 0, Math.PI * 2)
        mCtx.fill()
      })

      // Viewport boundaries
      const vpLeft = (-s.offsetX / s.scale - minX) * mScale + (MINIMAP_W - rangeX * mScale) / 2
      const vpTop = (-s.offsetY / s.scale - minY) * mScale + (MINIMAP_H - rangeY * mScale) / 2
      const vpW = (W / s.scale) * mScale
      const vpH = (H / s.scale) * mScale
      mCtx.strokeStyle = 'rgba(99, 102, 241, 0.5)'
      mCtx.lineWidth = 1
      mCtx.strokeRect(vpLeft, vpTop, vpW, vpH)
    }

    animFrameRef.current = requestAnimationFrame(draw)
  }, [triggerAutoLayout])

  // Resize canvas handler
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const handleResize = () => {
      const rect = container.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      stateRef.current.width = rect.width
      stateRef.current.height = rect.height

      const canvas = canvasRef.current
      if (canvas) {
        canvas.width = rect.width * dpr
        canvas.height = rect.height * dpr
        canvas.style.width = rect.width + 'px'
        canvas.style.height = rect.height + 'px'
      }

      const minimap = minimapCanvasRef.current
      if (minimap) {
        minimap.width = MINIMAP_W * dpr
        minimap.height = MINIMAP_H * dpr
        minimap.style.width = MINIMAP_W + 'px'
        minimap.style.height = MINIMAP_H + 'px'
      }
      stateRef.current.needsRedraw = true
    }

    const observer = new ResizeObserver(handleResize)
    observer.observe(container)
    handleResize()

    // Align canvas initially center
    if (stateRef.current.offsetX === 0) {
      stateRef.current.offsetX = container.clientWidth / 2
      stateRef.current.offsetY = container.clientHeight / 2
    }

    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    animFrameRef.current = requestAnimationFrame(draw)
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current)
    }
  }, [draw])

  // Mouse handlers
  const handleMouseDown = useCallback((e) => {
    if (e.button === 2) return // Right click context handler
    const rect = canvasRef.current.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const world = screenToWorld(mx, my)
    const node = findNodeAt(world.x, world.y)
    const s = stateRef.current
    s.needsRedraw = true

    if (node) {
      s.isDraggingNode = true
      s.dragNodeId = node.id
      s.dragNodeStartX = world.x - node.x
      s.dragNodeStartY = world.y - node.y
      onSelectNode(node.id)
    } else {
      s.isPanning = true
      s.panStartX = e.clientX
      s.panStartY = e.clientY
      s.panStartOffsetX = s.offsetX
      s.panStartOffsetY = s.offsetY
      onSelectNode(null)
    }
  }, [findNodeAt, screenToWorld, onSelectNode])

  const handleMouseMove = useCallback((e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const s = stateRef.current
    s.mouseX = mx
    s.mouseY = my
    s.needsRedraw = true

    if (s.isDraggingNode && s.dragNodeId) {
      const world = screenToWorld(mx, my)
      const ns = nodesRef.current
      const idx = ns.findIndex(n => n.id === s.dragNodeId)
      if (idx !== -1) {
        ns[idx] = {
          ...ns[idx],
          x: world.x - s.dragNodeStartX,
          y: world.y - s.dragNodeStartY,
        }
      }
    } else if (s.isPanning) {
      s.offsetX = s.panStartOffsetX + (e.clientX - s.panStartX)
      s.offsetY = s.panStartOffsetY + (e.clientY - s.panStartY)
    } else {
      const world = screenToWorld(mx, my)
      const node = findNodeAt(world.x, world.y)
      s.hoveredNodeId = node ? node.id : null
    }
  }, [screenToWorld, findNodeAt])

  const handleMouseUp = useCallback(() => {
    const s = stateRef.current
    if (s.isDraggingNode && s.dragNodeId) {
      const node = nodesRef.current.find(n => n.id === s.dragNodeId)
      if (node && onNodePositionUpdate) {
        onNodePositionUpdate(node.id, node.x, node.y)
      }
    }
    s.isDraggingNode = false
    s.dragNodeId = null
    s.isPanning = false
    s.needsRedraw = true
  }, [onNodePositionUpdate])

  const handleWheel = useCallback((e) => {
    e.preventDefault()
    const s = stateRef.current
    const rect = canvasRef.current.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top

    const zoomFactor = e.deltaY < 0 ? 1.1 : 1 / 1.1
    const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, s.scale * zoomFactor))

    s.offsetX = mx - (mx - s.offsetX) * (newScale / s.scale)
    s.offsetY = my - (my - s.offsetY) * (newScale / s.scale)
    s.scale = newScale
    s.needsRedraw = true
  }, [])

  const handleContextMenuEvent = useCallback((e) => {
    e.preventDefault()
    const rect = canvasRef.current.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const world = screenToWorld(mx, my)
    const node = findNodeAt(world.x, world.y)

    if (node && onContextMenu) {
      onContextMenu({ x: e.clientX, y: e.clientY, nodeId: node.id, nodeType: node.node_type })
    }
  }, [screenToWorld, findNodeAt, onContextMenu])

  // Attach non-passive wheel events
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', handleWheel)
  }, [handleWheel])

  return (
    <div className="knowledge-graph" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className={`knowledge-graph-canvas ${stateRef.current.isPanning ? 'panning' : ''}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onContextMenu={handleContextMenuEvent}
      />
      <div className="knowledge-graph-minimap">
        <canvas ref={minimapCanvasRef} />
      </div>
    </div>
  )
})

export default KnowledgeGraph
