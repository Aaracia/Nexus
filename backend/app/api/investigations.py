"""Investigation CRUD API endpoints."""

import json
import random
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.database import get_db
from app.models.db import Investigation, GraphNode, GraphEdge, AuditLog
from app.models.schemas import (
    InvestigationCreate,
    InvestigationUpdate,
    InvestigationResponse,
    InvestigationListResponse,
)

router = APIRouter(prefix="/api/investigations", tags=["investigations"])


@router.post("/", response_model=InvestigationResponse, status_code=201)
async def create_investigation(data: InvestigationCreate, db: AsyncSession = Depends(get_db)):
    """Create a new investigation, optionally with an initial target node."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    investigation = Investigation(
        id=str(uuid.uuid4()),
        name=data.name,
        description=data.description,
        status="active",
        target_type=data.target_type,
        target_value=data.target_value,
        tags=data.tags,
        created_at=now,
        updated_at=now,
        node_count=0,
        edge_count=0,
    )
    db.add(investigation)
    await db.flush()

    # Create initial node from target if provided
    if data.target_type and data.target_value:
        node = GraphNode(
            id=str(uuid.uuid4()),
            investigation_id=investigation.id,
            node_type=data.target_type,
            label=data.target_value,
            value=data.target_value,
            x=float(random.randint(300, 500)),
            y=float(random.randint(200, 400)),
            source_tool="manual",
            confidence=1.0,
            created_at=now,
        )
        db.add(node)
        investigation.node_count = 1

    # Audit log
    audit = AuditLog(
        id=str(uuid.uuid4()),
        investigation_id=investigation.id,
        event_type="INVESTIGATION_CREATED",
        details_json=json.dumps({"name": data.name, "target": data.target_value}),
        created_at=now,
    )
    db.add(audit)
    await db.commit()
    await db.refresh(investigation)

    return InvestigationResponse.model_validate(investigation)


@router.get("/", response_model=InvestigationListResponse)
async def list_investigations(
    status: str | None = Query(None),
    search: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List all investigations with optional status filter and text search."""
    query = select(Investigation).order_by(Investigation.updated_at.desc())

    if status:
        query = query.where(Investigation.status == status)
    if search:
        query = query.where(Investigation.name.ilike(f"%{search}%"))

    result = await db.execute(query)
    investigations = result.scalars().all()

    count_query = select(func.count(Investigation.id))
    if status:
        count_query = count_query.where(Investigation.status == status)
    if search:
        count_query = count_query.where(Investigation.name.ilike(f"%{search}%"))
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    return InvestigationListResponse(
        investigations=[InvestigationResponse.model_validate(inv) for inv in investigations],
        total=total,
    )


@router.get("/{investigation_id}", response_model=InvestigationResponse)
async def get_investigation(investigation_id: str, db: AsyncSession = Depends(get_db)):
    """Get a single investigation by ID."""
    result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    investigation = result.scalar_one_or_none()
    if not investigation:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return InvestigationResponse.model_validate(investigation)


@router.get("/{investigation_id}/active-tasks")
async def get_active_tasks(investigation_id: str):
    """Get currently running tools in background for an investigation."""
    from app.core.orchestrator import ACTIVE_TASKS
    tasks = ACTIVE_TASKS.get(investigation_id, [])
    # Return list of { "tool": str, "target_node_id": str, "started_at": str }
    return tasks


@router.put("/{investigation_id}", response_model=InvestigationResponse)
async def update_investigation(
    investigation_id: str, data: InvestigationUpdate, db: AsyncSession = Depends(get_db)
):
    """Update an investigation's name, description, status, or tags."""
    result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    investigation = result.scalar_one_or_none()
    if not investigation:
        raise HTTPException(status_code=404, detail="Investigation not found")

    update_data = data.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(investigation, key, value)
    investigation.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)

    await db.commit()
    await db.refresh(investigation)
    return InvestigationResponse.model_validate(investigation)


@router.delete("/{investigation_id}", status_code=204)
async def delete_investigation(investigation_id: str, db: AsyncSession = Depends(get_db)):
    """Delete an investigation and all related nodes, edges, and audit logs."""
    result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    investigation = result.scalar_one_or_none()
    if not investigation:
        raise HTTPException(status_code=404, detail="Investigation not found")

    # Cascade deletes
    await db.execute(delete(GraphEdge).where(GraphEdge.investigation_id == investigation_id))
    await db.execute(delete(GraphNode).where(GraphNode.investigation_id == investigation_id))
    await db.execute(delete(AuditLog).where(AuditLog.investigation_id == investigation_id))
    await db.delete(investigation)
    await db.commit()


@router.get("/{investigation_id}/report")
async def generate_investigation_report(investigation_id: str, db: AsyncSession = Depends(get_db)):
    """Generate a full markdown report for the investigation."""
    res_inv = await db.execute(select(Investigation).where(Investigation.id == investigation_id))
    inv = res_inv.scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investigation not found")

    res_nodes = await db.execute(select(GraphNode).where(GraphNode.investigation_id == investigation_id))
    nodes = res_nodes.scalars().all()

    # Group nodes by type
    nodes_by_type = {}
    for n in nodes:
        nodes_by_type.setdefault(n.node_type, []).append(n)

    md = [
        f"# Rapport d'Investigation OSINT : {inv.name}",
        f"**Cible :** {inv.target_value} ({inv.target_type})",
        f"**Date :** {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        f"**Statut :** {inv.status}",
        "",
        "## Résumé Exécutif",
        f"L'enquête a permis de cartographier **{len(nodes)}** entités distinctes.",
        ""
    ]

    # Filter highly relevant nodes
    relevant_nodes = []
    for n in nodes:
        meta = json.loads(n.metadata_json or "{}")
        score = meta.get("ai_score", 0.0)
        if score >= 0.65 or n.source_tool == "manual":
            relevant_nodes.append((n, meta))

    if relevant_nodes:
        md.append("### Découvertes Majeures (Pertinence Élevée)")
        for n, meta in sorted(relevant_nodes, key=lambda x: x[1].get("ai_score", 0), reverse=True)[:10]:
            score = meta.get('ai_score', 1.0)
            md.append(f"- **{n.node_type.upper()}** : `{n.value}` (Score: {int(score*100)}%) - via *{n.source_tool}*")
        md.append("")

    md.append("## Inventaire Détaillé par Type")
    for ntype, type_nodes in sorted(nodes_by_type.items()):
        md.append(f"### {ntype.capitalize()} ({len(type_nodes)})")
        for n in type_nodes:
            meta = json.loads(n.metadata_json or "{}")
            score_str = f" [Score IA: {int(meta.get('ai_score', 0)*100)}%]" if "ai_score" in meta else ""
            md.append(f"- `{n.value}` (Source: *{n.source_tool}*){score_str}")
        md.append("")

    return {"markdown": "\n".join(md)}
