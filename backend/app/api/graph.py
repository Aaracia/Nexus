"""Graph node & edge CRUD API endpoints."""

import json
import random
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.database import get_db
from app.models.db import Investigation, GraphNode, GraphEdge, AuditLog
from app.models.schemas import (
    GraphNodeCreate,
    GraphNodeUpdate,
    GraphNodeResponse,
    GraphEdgeCreate,
    GraphEdgeResponse,
    GraphDataResponse,
    BatchNodePositionUpdate,
)
from app.api.websocket import manager

router = APIRouter(
    prefix="/api/investigations/{investigation_id}/graph",
    tags=["graph"],
)


async def _get_investigation(investigation_id: str, db: AsyncSession) -> Investigation:
    result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    investigation = result.scalar_one_or_none()
    if not investigation:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return investigation


@router.get("/", response_model=GraphDataResponse)
async def get_graph_data(investigation_id: str, db: AsyncSession = Depends(get_db)):
    """Get all nodes and edges for an investigation."""
    await _get_investigation(investigation_id, db)

    nodes_result = await db.execute(
        select(GraphNode).where(GraphNode.investigation_id == investigation_id)
    )
    edges_result = await db.execute(
        select(GraphEdge).where(GraphEdge.investigation_id == investigation_id)
    )

    nodes = [GraphNodeResponse.model_validate(n) for n in nodes_result.scalars().all()]
    edges = [GraphEdgeResponse.model_validate(e) for e in edges_result.scalars().all()]

    return GraphDataResponse(nodes=nodes, edges=edges)


@router.post("/nodes", response_model=GraphNodeResponse, status_code=201)
async def create_node(
    investigation_id: str, data: GraphNodeCreate, db: AsyncSession = Depends(get_db)
):
    """Add a node to the investigation graph."""
    investigation = await _get_investigation(investigation_id, db)
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    node = GraphNode(
        id=str(uuid.uuid4()),
        investigation_id=investigation_id,
        node_type=data.node_type,
        label=data.label,
        value=data.value,
        x=data.x if data.x is not None else float(random.randint(100, 700)),
        y=data.y if data.y is not None else float(random.randint(100, 500)),
        metadata_json=json.dumps(data.metadata) if data.metadata else None,
        source_tool=data.source_tool,
        confidence=data.confidence or 1.0,
        created_at=now,
    )
    db.add(node)

    investigation.node_count = (investigation.node_count or 0) + 1
    investigation.updated_at = now

    # Audit
    audit = AuditLog(
        id=str(uuid.uuid4()),
        investigation_id=investigation_id,
        event_type="NODE_ADDED",
        details_json=json.dumps({"node_type": data.node_type, "label": data.label, "value": data.value}),
        created_at=now,
    )
    db.add(audit)
    await db.commit()
    await db.refresh(node)

    # Broadcast via WebSocket
    node_resp = GraphNodeResponse.model_validate(node)
    await manager.broadcast(investigation_id, {
        "type": "NODE_ADDED",
        "data": node_resp.model_dump(mode="json"),
    })

    return node_resp


@router.put("/nodes/{node_id}", response_model=GraphNodeResponse)
async def update_node(
    investigation_id: str, node_id: str, data: GraphNodeUpdate, db: AsyncSession = Depends(get_db)
):
    """Update a node (position, label, etc.)."""
    result = await db.execute(
        select(GraphNode).where(GraphNode.id == node_id, GraphNode.investigation_id == investigation_id)
    )
    node = result.scalar_one_or_none()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")

    update_data = data.model_dump(exclude_unset=True)
    if "metadata" in update_data:
        meta = update_data.pop("metadata")
        if meta is not None:
            node.metadata_json = json.dumps(meta)
    for key, value in update_data.items():
        setattr(node, key, value)

    # Update investigation timestamp
    inv_result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    inv = inv_result.scalar_one_or_none()
    if inv:
        inv.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)

    await db.commit()
    await db.refresh(node)
    return GraphNodeResponse.model_validate(node)


@router.put("/nodes/positions/batch", status_code=200)
async def update_node_positions_batch(
    investigation_id: str, data: BatchNodePositionUpdate, db: AsyncSession = Depends(get_db)
):
    """Batch update node positions."""
    node_ids = [p.id for p in data.positions]
    result = await db.execute(
        select(GraphNode).where(
            GraphNode.investigation_id == investigation_id, 
            GraphNode.id.in_(node_ids)
        )
    )
    nodes = result.scalars().all()
    
    pos_map = {p.id: p for p in data.positions}
    
    for node in nodes:
        if node.id in pos_map:
            node.x = pos_map[node.id].x
            node.y = pos_map[node.id].y
            
    await db.commit()
    return {"status": "success", "updated": len(nodes)}


@router.delete("/nodes/{node_id}", status_code=204)
async def delete_node(
    investigation_id: str, 
    node_id: str, 
    cascade: bool = False,
    db: AsyncSession = Depends(get_db)
):
    """Delete a node and all connected edges, optionally cascading to child nodes."""
    result = await db.execute(
        select(GraphNode).where(GraphNode.id == node_id, GraphNode.investigation_id == investigation_id)
    )
    node = result.scalar_one_or_none()
    if not node:
        raise HTTPException(status_code=404, detail="Node not found")

    nodes_to_delete_ids = {node_id}

    if cascade:
        all_edges_result = await db.execute(
            select(GraphEdge).where(GraphEdge.investigation_id == investigation_id)
        )
        all_edges = all_edges_result.scalars().all()

        in_edges = {}
        out_edges = {}
        for edge in all_edges:
            in_edges.setdefault(edge.target_node_id, set()).add(edge.source_node_id)
            out_edges.setdefault(edge.source_node_id, set()).add(edge.target_node_id)
        
        queue = [node_id]
        while queue:
            current = queue.pop(0)
            for target in out_edges.get(current, []):
                if target not in nodes_to_delete_ids:
                    sources = in_edges.get(target, set())
                    if sources.issubset(nodes_to_delete_ids):
                        nodes_to_delete_ids.add(target)
                        queue.append(target)

    # Delete edges connected to any of the deleted nodes
    edges_result = await db.execute(
        select(GraphEdge).where(
            GraphEdge.investigation_id == investigation_id,
            (GraphEdge.source_node_id.in_(nodes_to_delete_ids)) | 
            (GraphEdge.target_node_id.in_(nodes_to_delete_ids))
        )
    )
    edges_to_delete = edges_result.scalars().all()
    edge_count_removed = len(edges_to_delete)

    await db.execute(
        delete(GraphEdge).where(
            GraphEdge.investigation_id == investigation_id,
            (GraphEdge.source_node_id.in_(nodes_to_delete_ids)) | 
            (GraphEdge.target_node_id.in_(nodes_to_delete_ids))
        )
    )

    # Delete the nodes
    await db.execute(
        delete(GraphNode).where(
            GraphNode.investigation_id == investigation_id,
            GraphNode.id.in_(nodes_to_delete_ids)
        )
    )

    # Update counts
    node_count_removed = len(nodes_to_delete_ids)
    inv_result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    inv = inv_result.scalar_one_or_none()
    if inv:
        inv.node_count = max((inv.node_count or node_count_removed) - node_count_removed, 0)
        inv.edge_count = max((inv.edge_count or edge_count_removed) - edge_count_removed, 0)
        inv.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)

    await db.commit()

    # Broadcast deletion for each node
    for nid in nodes_to_delete_ids:
        await manager.broadcast(investigation_id, {
            "type": "NODE_DELETED",
            "data": {"node_id": nid},
        })


@router.post("/edges", response_model=GraphEdgeResponse, status_code=201)
async def create_edge(
    investigation_id: str, data: GraphEdgeCreate, db: AsyncSession = Depends(get_db)
):
    """Add an edge between two nodes."""
    investigation = await _get_investigation(investigation_id, db)
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    # Verify both nodes exist
    for nid in [data.source_node_id, data.target_node_id]:
        r = await db.execute(select(GraphNode).where(GraphNode.id == nid))
        if not r.scalar_one_or_none():
            raise HTTPException(status_code=404, detail=f"Node {nid} not found")

    edge = GraphEdge(
        id=str(uuid.uuid4()),
        investigation_id=investigation_id,
        source_node_id=data.source_node_id,
        target_node_id=data.target_node_id,
        relationship=data.relationship,
        label=data.label,
        weight=data.weight or 1.0,
        source_tool=data.source_tool,
        created_at=now,
    )
    db.add(edge)

    investigation.edge_count = (investigation.edge_count or 0) + 1
    investigation.updated_at = now

    # Audit
    audit = AuditLog(
        id=str(uuid.uuid4()),
        investigation_id=investigation_id,
        event_type="EDGE_ADDED",
        details_json=json.dumps({
            "relationship": data.relationship,
            "source": data.source_node_id,
            "target": data.target_node_id,
        }),
        created_at=now,
    )
    db.add(audit)
    await db.commit()
    await db.refresh(edge)

    edge_resp = GraphEdgeResponse.model_validate(edge)
    await manager.broadcast(investigation_id, {
        "type": "EDGE_ADDED",
        "data": edge_resp.model_dump(mode="json"),
    })

    return edge_resp


@router.delete("/edges/{edge_id}", status_code=204)
async def delete_edge(investigation_id: str, edge_id: str, db: AsyncSession = Depends(get_db)):
    """Delete an edge."""
    result = await db.execute(
        select(GraphEdge).where(GraphEdge.id == edge_id, GraphEdge.investigation_id == investigation_id)
    )
    edge = result.scalar_one_or_none()
    if not edge:
        raise HTTPException(status_code=404, detail="Edge not found")

    await db.delete(edge)

    inv_result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    inv = inv_result.scalar_one_or_none()
    if inv:
        inv.edge_count = max((inv.edge_count or 1) - 1, 0)
        inv.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)

    await db.commit()

    await manager.broadcast(investigation_id, {
        "type": "EDGE_DELETED",
        "data": {"edge_id": edge_id},
    })
