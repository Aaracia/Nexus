"""Pydantic v2 schemas for request/response validation."""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict


# ── Investigation ────────────────────────────────────────

class InvestigationCreate(BaseModel):
    name: str
    description: Optional[str] = None
    target_type: Optional[str] = None
    target_value: Optional[str] = None
    tags: Optional[str] = None


class InvestigationUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    tags: Optional[str] = None


class InvestigationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: Optional[str] = None
    status: str
    target_type: Optional[str] = None
    target_value: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    node_count: int
    edge_count: int
    tags: Optional[str] = None


class InvestigationListResponse(BaseModel):
    investigations: list[InvestigationResponse]
    total: int


# ── Graph Node ───────────────────────────────────────────

class GraphNodeCreate(BaseModel):
    node_type: str
    label: str
    value: str
    x: Optional[float] = None
    y: Optional[float] = None
    metadata: Optional[dict] = None
    source_tool: Optional[str] = None
    confidence: Optional[float] = 1.0


class GraphNodeUpdate(BaseModel):
    label: Optional[str] = None
    value: Optional[str] = None
    x: Optional[float] = None
    y: Optional[float] = None
    metadata: Optional[dict] = None


class NodePosition(BaseModel):
    id: str
    x: float
    y: float


class BatchNodePositionUpdate(BaseModel):
    positions: list[NodePosition]


class GraphNodeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    investigation_id: str
    node_type: str
    label: str
    value: str
    x: float
    y: float
    metadata_json: Optional[str] = None
    source_tool: Optional[str] = None
    confidence: float
    created_at: datetime


# ── Graph Edge ───────────────────────────────────────────

class GraphEdgeCreate(BaseModel):
    source_node_id: str
    target_node_id: str
    relationship: str
    label: Optional[str] = None
    weight: Optional[float] = 1.0
    source_tool: Optional[str] = None


class GraphEdgeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    investigation_id: str
    source_node_id: str
    target_node_id: str
    relationship: str
    label: Optional[str] = None
    weight: float
    source_tool: Optional[str] = None
    created_at: datetime


# ── Graph Data (combined) ────────────────────────────────

class GraphDataResponse(BaseModel):
    nodes: list[GraphNodeResponse]
    edges: list[GraphEdgeResponse]


# ── Audit Log ────────────────────────────────────────────

class AuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    investigation_id: Optional[str] = None
    event_type: str
    details_json: Optional[str] = None
    created_at: datetime
