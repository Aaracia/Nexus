"""API endpoints for listing and executing OSINT tools."""

from typing import Any, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.database import get_db
from app.models.db import Investigation, GraphNode
from app.tools import registry
from app.core.orchestrator import execute_tool_task

router = APIRouter(
    prefix="/api/investigations/{investigation_id}/tools",
    tags=["tools"],
)


class ToolRunRequest(BaseModel):
    tool_name: str
    target_node_id: str
    options: Optional[dict[str, Any]] = None


class ToolResponse(BaseModel):
    name: str
    label: str
    description: str
    input_types: list[str]
    docker_image: Optional[str]


@router.get("/", response_model=list[ToolResponse])
async def list_available_tools(
    investigation_id: str,
    node_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List all available tools. If node_id is provided, filters tools by node type compatibility."""
    # Verify investigation exists
    result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Investigation not found")

    tools = registry.list_tools()

    if node_id:
        node_result = await db.execute(
            select(GraphNode).where(
                GraphNode.id == node_id, GraphNode.investigation_id == investigation_id
            )
        )
        node = node_result.scalar_one_or_none()
        if not node:
            raise HTTPException(status_code=404, detail="Node not found")
        tools = registry.list_tools_for_input(node.node_type)

    return [
        ToolResponse(
            name=t.name,
            label=t.label,
            description=t.description,
            input_types=t.input_types,
            docker_image=t.docker_image,
        )
        for t in tools
    ]


@router.post("/run", status_code=202)
async def run_osint_tool(
    investigation_id: str,
    request: ToolRunRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """Trigger an OSINT tool execution in the background."""
    # 1. Verify investigation exists
    inv_result = await db.execute(
        select(Investigation).where(Investigation.id == investigation_id)
    )
    if not inv_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Investigation not found")

    # 2. Verify target node exists
    node_result = await db.execute(
        select(GraphNode).where(
            GraphNode.id == request.target_node_id,
            GraphNode.investigation_id == investigation_id,
        )
    )
    node = node_result.scalar_one_or_none()
    if not node:
        raise HTTPException(status_code=404, detail="Target node not found")

    # 3. Verify tool exists
    tool = registry.get_tool(request.tool_name)
    if not tool:
        raise HTTPException(status_code=400, detail=f"Tool '{request.tool_name}' not found")

    # 4. Check compatibility
    if node.node_type not in tool.input_types:
        raise HTTPException(
            status_code=400,
            detail=f"Tool '{request.tool_name}' does not support input type '{node.node_type}'",
        )

    # 5. Enqueue background execution task
    background_tasks.add_task(
        execute_tool_task,
        investigation_id=investigation_id,
        tool_name=request.tool_name,
        target_node_id=request.target_node_id,
        options=request.options,
    )

    return {
        "status": "queued",
        "message": f"Execution of tool '{request.tool_name}' successfully queued.",
    }
