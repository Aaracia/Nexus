"""SQLAlchemy ORM models for Nexus."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String, Text

from app.db.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)



class Investigation(Base):
    __tablename__ = "investigations"

    id = Column(String, primary_key=True, default=_uuid)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String(20), default="active")  # active, archived, completed
    target_type = Column(String(50), nullable=True)  # email, domain, username, ip, phone, organization
    target_value = Column(String(500), nullable=True)
    created_at = Column(DateTime, default=_utcnow)
    updated_at = Column(DateTime, default=_utcnow, onupdate=_utcnow)
    node_count = Column(Integer, default=0)
    edge_count = Column(Integer, default=0)
    tags = Column(String(500), nullable=True)


class GraphNode(Base):
    __tablename__ = "graph_nodes"

    id = Column(String, primary_key=True, default=_uuid)
    investigation_id = Column(String, ForeignKey("investigations.id", ondelete="CASCADE"), nullable=False)
    node_type = Column(String(50), nullable=False)  # person, email, domain, ip, username, phone, organization, location, document, social_profile
    label = Column(String(255), nullable=False)
    value = Column(String(500), nullable=False)
    x = Column(Float, default=400.0)
    y = Column(Float, default=300.0)
    metadata_json = Column(Text, nullable=True)
    source_tool = Column(String(100), nullable=True)
    confidence = Column(Float, default=1.0)
    created_at = Column(DateTime, default=_utcnow)


class GraphEdge(Base):
    __tablename__ = "graph_edges"

    id = Column(String, primary_key=True, default=_uuid)
    investigation_id = Column(String, ForeignKey("investigations.id", ondelete="CASCADE"), nullable=False)
    source_node_id = Column(String, ForeignKey("graph_nodes.id", ondelete="CASCADE"), nullable=False)
    target_node_id = Column(String, ForeignKey("graph_nodes.id", ondelete="CASCADE"), nullable=False)
    relationship = Column(String(100), nullable=False)  # owns, resolves_to, found_on, linked_to, member_of, located_at
    label = Column(String(255), nullable=True)
    weight = Column(Float, default=1.0)
    source_tool = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=_utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String, primary_key=True, default=_uuid)
    investigation_id = Column(String, ForeignKey("investigations.id", ondelete="CASCADE"), nullable=True)
    event_type = Column(String(50), nullable=False)  # INVESTIGATION_CREATED, NODE_ADDED, EDGE_ADDED, TOOL_EXECUTED, LLM_REQUEST
    details_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_utcnow)
