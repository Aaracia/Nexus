"""Nexus — FastAPI Application Entry Point."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db.database import init_db
from app.api.investigations import router as investigations_router
from app.api.graph import router as graph_router
from app.api.audit import router as audit_router
from app.api.tools import router as tools_router
from app.api.playbooks import router as playbooks_router
from app.api.websocket import manager
import logging

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize the database on startup."""
    await init_db()
    yield


app = FastAPI(
    title="Nexus API",
    description="Automated OSINT investigation platform with knowledge graph",
    version="0.1.0",
    lifespan=lifespan,
)

# CORS — allow frontend origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS + ["*"],  # permissive for dev
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routers
app.include_router(investigations_router)
app.include_router(graph_router)
app.include_router(audit_router)
app.include_router(tools_router)
app.include_router(playbooks_router)



@app.get("/")
async def root():
    """API health check and info."""
    return {
        "name": "Nexus API",
        "version": "0.1.0",
        "status": "operational",
        "docs": "/docs",
    }


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.websocket("/ws/{investigation_id}")
async def websocket_endpoint(websocket: WebSocket, investigation_id: str):
    """WebSocket endpoint for real-time investigation updates."""
    await manager.connect(websocket, investigation_id)
    try:
        while True:
            # Keep connection alive, receive any client messages
            data = await websocket.receive_text()
            # Echo back for now — future: handle client commands
            await websocket.send_text(f"received: {data}")
    except WebSocketDisconnect:
        manager.disconnect(websocket, investigation_id)
