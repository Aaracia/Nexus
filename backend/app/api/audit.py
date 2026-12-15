"""Audit trail API endpoints."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.database import get_db
from app.models.db import Investigation, AuditLog
from app.models.schemas import AuditLogResponse

router = APIRouter(
    prefix="/api/investigations/{investigation_id}/audit",
    tags=["audit"],
)


@router.get("/", response_model=list[AuditLogResponse])
async def list_audit_logs(
    investigation_id: str,
    limit: int = Query(50, ge=1, le=500),
    event_type: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """List audit logs for an investigation, ordered by most recent first."""
    # Verify investigation exists
    result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Investigation not found")

    query = (
        select(AuditLog)
        .where(AuditLog.investigation_id == investigation_id)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    )

    if event_type:
        query = query.where(AuditLog.event_type == event_type)

    result = await db.execute(query)
    logs = result.scalars().all()

    return [AuditLogResponse.model_validate(log) for log in logs]
