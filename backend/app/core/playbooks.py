import asyncio
import logging
from sqlalchemy import select
from app.db.database import async_session
from app.models.db import GraphNode, Investigation
from app.api.websocket import manager as ws_manager
from app.core.orchestrator import execute_tool_task

logger = logging.getLogger("playbooks")

PLAYBOOKS = [
    {
        "id": "person_recon_base",
        "name": "Reconnaissance de Personne (Base)",
        "description": "Recherche pas-à-pas sur une personne : d'abord le web, puis les comptes sociaux.",
        "allowed_root_types": ["username", "email", "phone", "person"],
        "steps": [
            {
                "description": "Étape 1 : Recherche Web (Sites et Mentions)",
                "actions": [
                    {"tool": "dorker", "target_types": ["username", "email", "phone", "person"]},
                    {"tool": "person_lookup", "target_types": ["person"]}
                ]
            },
            {
                "description": "Étape 2 : Recherche de Profils Sociaux",
                "actions": [
                    {"tool": "maigret", "target_types": ["username", "person"]}
                ]
            }
        ]
        # PII Extractor n'est plus lancé automatiquement ici : sur une page/PDF
        # volumineuse (annuaire, document officiel...) il peut extraire des
        # centaines d'entités sans rapport avec la cible. Il reste disponible
        # à la demande, nœud par nœud (clic droit / panneau d'inspection).
    }
]


def get_playbooks():
    return PLAYBOOKS

def get_playbooks_for_type(node_type: str):
    return [p for p in PLAYBOOKS if node_type in p["allowed_root_types"]]


async def _broadcast_playbook(investigation_id: str, message: str, step_index: int, total_steps: int, status: str = "running"):
    await ws_manager.broadcast(investigation_id, {
        "type": "PLAYBOOK_PROGRESS",
        "data": {
            "message": message,
            "step_index": step_index,
            "total_steps": total_steps,
            "status": status
        }
    })

async def run_playbook_task(investigation_id: str, playbook_id: str):
    logger.error(f"PLAYBOOK TASK LAUNCHED: {playbook_id} for {investigation_id}")
    playbook = next((p for p in PLAYBOOKS if p["id"] == playbook_id), None)
    if not playbook:
        logger.error(f"Playbook {playbook_id} not found")
        return

    logger.info(f"Starting Playbook {playbook['name']} for investigation {investigation_id}")
    
    async with async_session() as db:
        res = await db.execute(select(Investigation).where(Investigation.id == investigation_id))
        inv = res.scalar_one_or_none()
        if inv:
            inv.status = "playbook_running"
            await db.commit()

    processed_tasks = set() # Store "node_id:tool_name" to avoid duplicates

    try:
        total_steps = len(playbook["steps"])
        for step_idx, step in enumerate(playbook["steps"]):
            step_num = step_idx + 1
            await _broadcast_playbook(investigation_id, f"Démarrage : {step['description']}", step_num, total_steps)
            
            # Fetch all current nodes in the investigation
            async with async_session() as db:
                res = await db.execute(select(GraphNode).where(GraphNode.investigation_id == investigation_id))
                nodes = res.scalars().all()

            tasks = []
            # Plan tool executions
            for action in step["actions"]:
                tool_name = action["tool"]
                target_types = action["target_types"]
                
                for node in nodes:
                    logger.info(f"Checking node {node.id} of type {node.node_type} against target_types {target_types}")
                    if node.node_type in target_types:
                        task_key = f"{node.id}:{tool_name}"
                        if task_key not in processed_tasks:
                            processed_tasks.add(task_key)
                            logger.info(f"Queueing task for {tool_name} on node {node.id}")
                            tasks.append(execute_tool_task(investigation_id, tool_name, node.id))

            if tasks:
                await _broadcast_playbook(investigation_id, f"{step['description']} ({len(tasks)} tâches lancées)", step_num, total_steps)
                results = await asyncio.gather(*tasks, return_exceptions=True)
                for i, res in enumerate(results):
                    if isinstance(res, Exception):
                        logger.error(f"Task {i} in playbook {playbook_id} failed with exception: {res}", exc_info=res)
            else:
                await _broadcast_playbook(investigation_id, f"{step['description']} (Aucune tâche pertinente trouvée)", step_num, total_steps)

        # Finished
        await _broadcast_playbook(investigation_id, f"Playbook '{playbook['name']}' terminé !", total_steps, total_steps, status="completed")

    except Exception as e:
        logger.error(f"Error in playbook {playbook_id}: {e}")
        await _broadcast_playbook(investigation_id, f"Erreur critique dans le playbook: {str(e)}", 0, 0, status="error")
    
    finally:
        async with async_session() as db:
            res = await db.execute(select(Investigation).where(Investigation.id == investigation_id))
            inv = res.scalar_one_or_none()
            if inv and inv.status == "playbook_running":
                inv.status = "completed"
                await db.commit()
