"""WebSocket connection manager for real-time updates."""

import json
from typing import Any

from fastapi import WebSocket


class ConnectionManager:
    """Manages WebSocket connections grouped by investigation ID."""

    def __init__(self):
        self._connections: dict[str, list[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, investigation_id: str):
        await websocket.accept()
        if investigation_id not in self._connections:
            self._connections[investigation_id] = []
        self._connections[investigation_id].append(websocket)

    def disconnect(self, websocket: WebSocket, investigation_id: str):
        if investigation_id in self._connections:
            self._connections[investigation_id] = [
                ws for ws in self._connections[investigation_id] if ws != websocket
            ]
            if not self._connections[investigation_id]:
                del self._connections[investigation_id]

    async def broadcast(self, investigation_id: str, message: dict[str, Any]):
        """Send a JSON message to all clients connected to an investigation."""
        if investigation_id not in self._connections:
            return
        data = json.dumps(message, default=str)
        dead: list[WebSocket] = []
        for ws in self._connections[investigation_id]:
            try:
                await ws.send_text(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws, investigation_id)


manager = ConnectionManager()
