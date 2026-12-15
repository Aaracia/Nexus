from fastapi import APIRouter, BackgroundTasks, HTTPException
from pydantic import BaseModel
from typing import List, Optional
from app.core.playbooks import get_playbooks_for_type, run_playbook_task, get_playbooks

router = APIRouter(
    prefix="/api/investigations/{investigation_id}/playbooks",
    tags=["playbooks"],
)

class PlaybookStepResponse(BaseModel):
    description: str
    actions: list[dict]

class PlaybookResponse(BaseModel):
    id: str
    name: str
    description: str
    allowed_root_types: List[str]
    steps: List[PlaybookStepResponse]

class RunPlaybookRequest(BaseModel):
    playbook_id: str


@router.get("", response_model=List[PlaybookResponse])
async def list_playbooks(investigation_id: str, node_type: Optional[str] = None):
    """List available playbooks, optionally filtered by the selected root node type."""
    if node_type:
        return get_playbooks_for_type(node_type)
    return get_playbooks()


@router.post("/run")
async def start_playbook(investigation_id: str, body: RunPlaybookRequest, background_tasks: BackgroundTasks):
    """Start a playbook execution in the background."""
    playbooks = get_playbooks()
    if not any(p["id"] == body.playbook_id for p in playbooks):
        raise HTTPException(status_code=404, detail="Playbook not found")
        
    background_tasks.add_task(
        run_playbook_task,
        investigation_id=investigation_id,
        playbook_id=body.playbook_id
    )
    return {"status": "started", "playbook_id": body.playbook_id}
