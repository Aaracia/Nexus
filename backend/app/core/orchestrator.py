import json
import logging
import re
import time
import uuid
import math
import httpx
import asyncio
from datetime import datetime, timezone
from typing import Any

from app.core.text_extraction import extract_text

from sqlalchemy import select

from app.db.database import async_session
from app.models.db import Investigation, GraphNode, GraphEdge, AuditLog
from app.models.schemas import GraphNodeResponse, GraphEdgeResponse
from app.tools import registry
import collections
from app.core.docker_manager import docker_manager
from app.api.websocket import manager as ws_manager

logger = logging.getLogger("orchestrator")

# Registre en mémoire des tâches actives par investigation
# Format: { "investigation_id": [ {"tool": "maigret", "target_node_id": "...", "started_at": "..."} ] }
ACTIVE_TASKS = collections.defaultdict(list)

# Node types whose `value` is itself a page URL — worth an HTTP check before
# it's added to the graph (Maigret's "social_profile" nodes ARE the profile
# URL, not a separate child node, so they must be checked exactly like "url").
_URL_LIKE_NODE_TYPES = {"url", "social_profile"}

# Soft-404 phrases: the page returns HTTP 200 but the content says the
# profile/channel doesn't actually exist. Only phrases confirmed specific
# enough to not misfire on a real profile's own content.
_FALSE_POSITIVE_INDICATORS = [
    "user not found", "account suspended", "no such user",
    "this page is not available", "sorry, this page isn't available",
    "this account doesn't exist",
    "channel does not exist", "this channel does not exist",
    "sorry, that page doesn't exist",
    "user profile not found",
    "<title>404",
]

_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
_OG_TITLE_RE = re.compile(r'<meta property="og:title" content="([^"]*)"', re.IGNORECASE)

# YouTube shows an identical cookie-consent wall (HTTP 200) for both real and
# fake channels unless a consent decision is already present — this SOCS
# cookie skips the wall and lets a missing channel actually 404.
_YOUTUBE_CONSENT_COOKIES = {
    "SOCS": "CAISNQgREitib3FfaWRlbnRpdHlmcm9udGVuZHVpc2VydmVyXzIwMjMwNjA4LjA2X3AwGgJlbiACGgYIgLXOowY"
}

# Public web client-id Twitch's own front-end uses for anonymous GQL queries.
_TWITCH_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko"

_INSTAGRAM_HEADERS = {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15"
}


def _last_path_segment(url: str) -> str:
    """Extract the username/handle from a profile URL (strips a leading @)."""
    from urllib.parse import urlparse
    path = urlparse(url).path.strip("/")
    if not path:
        return ""
    return path.split("/")[-1].lstrip("@")


def _resolve_check_url(url: str) -> tuple[str, dict[str, str]]:
    """
    Some platforms return the same bot-check/consent page (HTTP 200) whether
    or not the profile exists, which defeats plain-text validation. Route
    those to a variant known to actually 404 on a missing profile.
    """
    if "youtube.com" in url:
        return url, _YOUTUBE_CONSENT_COOKIES
    # Note: reddit.com has no reliable unauthenticated check — both
    # www.reddit.com and old.reddit.com serve an inconsistent bot-check wall
    # that has been observed 404'ing on real accounts. Left unvalidated
    # (assumed valid) rather than risk deleting a real profile.
    if "medium.com" in url:
        # Medium's profile pages sit behind a Cloudflare challenge either way,
        # but its RSS feed is public and cleanly 404s for a missing @handle.
        handle = _last_path_segment(url)
        return f"https://medium.com/feed/@{handle}", {}
    return url, {}


def _is_missing_profile(url: str, status_code: int, raw_text: str) -> bool:
    """
    Platform-specific checks for sites where a missing profile still returns
    HTTP 200 with no textual "not found" message — but a real profile always
    renders identifying metadata, so its absence gives a fake one away.
    Verified against a real + a fake account on each site before shipping.
    """
    if status_code != 200:
        return False
    if "twitter.com" in url or "x.com" in url or "pinterest.com" in url:
        match = _TITLE_RE.search(raw_text)
        title = match.group(1).strip() if match else ""
        return title == ""
    if "instagram.com" in url:
        return not _OG_TITLE_RE.search(raw_text)
    return False


async def _check_platform_api(client: httpx.AsyncClient, url: str) -> bool | None:
    """
    A few platforms expose a small no-auth API/endpoint that answers the
    existence question directly and far more reliably than scraping their
    (heavily bot-gated) HTML profile page. Returns None to fall back to the
    generic HTML check when the platform has no such shortcut, or if the
    API call itself failed (network error, unexpected shape, etc).
    """
    handle = _last_path_segment(url)
    if not handle:
        return None

    try:
        if "gitlab.com" in url:
            r = await client.get(f"https://gitlab.com/api/v4/users?username={handle}")
            if r.status_code == 200:
                return len(r.json()) > 0
            return None

        if "twitch.tv" in url:
            payload = [{
                "operationName": "UserBanStatus",
                "variables": {"login": handle},
                "query": "query UserBanStatus($login: String){user(login:$login){id}}",
            }]
            r = await client.post(
                "https://gql.twitch.tv/gql",
                headers={"Client-ID": _TWITCH_CLIENT_ID},
                json=payload,
            )
            if r.status_code == 200:
                data = r.json()
                return bool(data and data[0].get("data", {}).get("user"))
            return None
    except Exception:
        return None

    return None


async def _validate_url(client: httpx.AsyncClient, finding: dict[str, Any]) -> bool:
    node_data = finding.get("node", {})
    if node_data.get("node_type") not in _URL_LIKE_NODE_TYPES:
        return True

    url = node_data.get("value")
    if not url:
        return True

    try:
        api_result = await _check_platform_api(client, url)
        if api_result is not None:
            return api_result

        check_url, extra_cookies = _resolve_check_url(url)
        extra_headers = _INSTAGRAM_HEADERS if "instagram.com" in url else None

        response = await client.get(
            check_url, follow_redirects=True, cookies=extra_cookies, headers=extra_headers
        )
        # We only strictly reject 404s. 403/401/500 could just be bot protection.
        if response.status_code == 404:
            return False

        if _is_missing_profile(check_url, response.status_code, response.text):
            return False

        # Only check text if it's a 200 OK (some sites return 200 for missing profiles)
        if response.status_code == 200:
            clean_text = extract_text(response)
            # Sauvegarder le texte propre (pas le HTML brut) pour l'IA Ollama
            finding.setdefault("node", {}).setdefault("metadata", {})["full_text"] = clean_text

            text = clean_text.lower()
            for indicator in _FALSE_POSITIVE_INDICATORS:
                if indicator in text:
                    return False

        return True
    except Exception:
        # On connection errors or timeouts, we ASSUME it's a valid finding
        # (could be Cloudflare blocking our simple httpx client)
        return True

async def filter_findings_async(findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Asynchronously validates page-backed findings (url, social_profile) and drops dead links."""
    if not findings:
        return []

    checkable = [f for f in findings if f.get("node", {}).get("node_type") in _URL_LIKE_NODE_TYPES]
    other_findings = [f for f in findings if f.get("node", {}).get("node_type") not in _URL_LIKE_NODE_TYPES]

    if not checkable:
        return findings

    # Validate concurrently
    async with httpx.AsyncClient(timeout=8.0, verify=False, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36"}) as client:
        tasks = [_validate_url(client, f) for f in checkable]
        results = await asyncio.gather(*tasks, return_exceptions=True)

    valid_checkable = [f for f, is_valid in zip(checkable, results) if is_valid is True]

    return other_findings + valid_checkable


async def execute_tool_task(
    investigation_id: str,
    tool_name: str,
    target_node_id: str,
    options: dict[str, Any] | None = None,
):
    """Background task orchestrating the lifecycle of an OSINT tool execution."""
    start_time = time.time()
    logger.info(f"Starting background execution for tool '{tool_name}' on node '{target_node_id}'")

    task_entry = {
        "tool": tool_name,
        "target_node_id": target_node_id,
        "started_at": datetime.now(timezone.utc).isoformat()
    }
    ACTIVE_TASKS[investigation_id].append(task_entry)

    try:
        # Broadcast tool started status
        await ws_manager.broadcast(investigation_id, {
            "type": "TOOL_STARTED",
            "data": {
                "tool": tool_name,
                "target_node_id": target_node_id,
                "timestamp": task_entry["started_at"]
            }
        })

        tool = registry.get_tool(tool_name)
        if not tool:
            error_msg = f"Tool '{tool_name}' not found in registry."
            logger.error(error_msg)
            await _log_error(investigation_id, tool_name, error_msg)
            return

        async with async_session() as db:
            try:
                # 1. Fetch target node & investigation
                node_result = await db.execute(
                    select(GraphNode).where(
                        GraphNode.id == target_node_id,
                        GraphNode.investigation_id == investigation_id
                    )
                )
                target_node = node_result.scalar_one_or_none()
                if not target_node:
                    raise ValueError(f"Target node '{target_node_id}' not found.")

                inv_result = await db.execute(
                    select(Investigation).where(Investigation.id == investigation_id)
                )
                investigation = inv_result.scalar_one_or_none()
                if not investigation:
                    raise ValueError(f"Investigation '{investigation_id}' not found.")

                # 2. Check input type compatibility
                if target_node.node_type not in tool.input_types:
                    raise ValueError(
                        f"Tool '{tool_name}' does not support input type '{target_node.node_type}'"
                    )

                # 3. Inject Context into options
                if options is None:
                    options = {}
                options["target_node_type"] = target_node.node_type
                options["target_node_label"] = target_node.label
                options["target_node_value"] = target_node.value

                edge_result = await db.execute(
                    select(GraphEdge).where(GraphEdge.target_node_id == target_node.id).limit(1)
                )
                incoming_edge = edge_result.scalar_one_or_none()
            
                if incoming_edge:
                    parent_result = await db.execute(
                        select(GraphNode).where(GraphNode.id == incoming_edge.source_node_id)
                    )
                    parent_node = parent_result.scalar_one_or_none()
                    if parent_node:
                        options["parent_node_value"] = parent_node.value
                        options["parent_node_type"] = parent_node.node_type
                        options["parent_node_label"] = parent_node.label

                # Extract context for later AI filtering
                original_target = investigation.target_value if investigation else target_node.value
                target_node_value = target_node.value
                target_node_x = target_node.x
                target_node_y = target_node.y

            except Exception as e:
                logger.error(f"Error fetching DB context for tool '{tool_name}': {e}", exc_info=True)
                await _log_error(investigation_id, tool_name, str(e), target_node_id)
                return

        # 4. Execution logic OUTSIDE of DB session
        try:
            if tool.is_docker and tool.docker_image:
                # Build docker command list
                command = tool.build_command(target_node_value, options)

                async def handle_log(line: str):
                    await ws_manager.broadcast_to_investigation(
                        investigation_id,
                        {
                            "type": "tool_progress",
                            "tool": tool_name,
                            "target": target_node_value,
                            "message": line
                        }
                    )

                # Run Docker container
                stdout = await docker_manager.run_container(
                    image=tool.docker_image,
                    command=command,
                    timeout_sec=1800,
                    on_log=handle_log
                )
            
                # Parse output
                findings = tool.parse_output(stdout, options)
            else:
                # Execute via async native Python implementation
                findings = await tool.execute(target_node_value, options)

            # Filter findings asynchronously to remove false positives
            if findings:
                findings = await filter_findings_async(findings)
                
            if findings:
                from app.core.relevance_engine import score_node_async, decide_action, _extract_root_keywords
                root_keywords = _extract_root_keywords(original_target)
                
                ai_filtered_findings = []
                for finding in findings:
                    node_data = finding["node"]
                    node_to_score = {**node_data, "source_tool": tool_name}
                    ai_score, ai_reason = await score_node_async(node_to_score, original_target, root_keywords)
                    action = decide_action(ai_score)
                    
                    if action == "DISCARD":
                        continue
                        
                    meta = dict(node_data.get("metadata") or {})
                    meta["ai_score"] = ai_score
                    meta["ai_reason"] = ai_reason
                    meta["ai_action"] = action
                    node_data["metadata"] = meta
                    
                    ai_filtered_findings.append(finding)
                
                findings = ai_filtered_findings

        except Exception as e:
            logger.error(f"Error executing tool logic '{tool_name}': {e}", exc_info=True)
            await _log_error(investigation_id, tool_name, str(e), target_node_id)
            return

        # 6. Process findings and map to DB, RE-OPENING session
        async with async_session() as db:
            try:
                # Re-fetch investigation and target node to attach elements
                inv_result = await db.execute(
                    select(Investigation).where(Investigation.id == investigation_id)
                )
                investigation = inv_result.scalar_one_or_none()
                if not investigation:
                    raise ValueError(f"Investigation '{investigation_id}' disappeared.")

                nodes_added = 0
                edges_added = 0
                now = datetime.now(timezone.utc).replace(tzinfo=None)
                num_findings = len(findings)

                for idx, finding in enumerate(findings):
                    node_data = finding["node"]
                    rel_type = finding["relationship"]

                    # Deduplicate Node: check if node value already exists in this investigation
                    existing_node_result = await db.execute(
                        select(GraphNode).where(
                            GraphNode.investigation_id == investigation_id,
                            GraphNode.node_type == node_data["node_type"],
                            GraphNode.value == node_data["value"]
                        ).limit(1)
                    )
                    existing_node = existing_node_result.scalar_one_or_none()

                    if existing_node:
                        new_node = existing_node
                    else:
                        # Calculate structured orbital positions to prevent clustering overlap
                        if num_findings > 0:
                            angle = (2 * math.pi * idx) / num_findings
                            # Alternating orbit depths (e.g. 240px, 300px, 360px) to spread labels
                            radius = 240.0 + (60.0 * (idx % 3))
                            x_pos = target_node_x + radius * math.cos(angle)
                            y_pos = target_node_y + radius * math.sin(angle)
                        else:
                            x_pos = target_node_x + float(uuid.uuid4().int % 200 - 100)
                            y_pos = target_node_y + float(uuid.uuid4().int % 200 - 100)

                        # Insert new node
                        new_node = GraphNode(
                            id=str(uuid.uuid4()),
                            investigation_id=investigation_id,
                            node_type=node_data["node_type"],
                            label=node_data["label"],
                            value=node_data["value"],
                            x=x_pos,
                            y=y_pos,
                            metadata_json=json.dumps(node_data["metadata"]) if node_data.get("metadata") else None,
                            source_tool=tool_name,
                            confidence=node_data.get("confidence", 1.0),
                            created_at=now
                        )
                        db.add(new_node)
                        nodes_added += 1
                        # Flush to get DB attributes and confirm ID
                        await db.flush()

                        # Broadcast new node
                        await ws_manager.broadcast(investigation_id, {
                            "type": "NODE_ADDED",
                            "data": GraphNodeResponse.model_validate(new_node).model_dump(mode="json")
                        })

                    # Determine source node for the edge
                    edge_source_id = target_node_id
                    source_node_value = finding.get("source_node_value")
                    source_node_type = finding.get("source_node_type")
                    
                    if source_node_value and source_node_type:
                        parent_result = await db.execute(
                            select(GraphNode).where(
                                GraphNode.investigation_id == investigation_id,
                                GraphNode.node_type == source_node_type,
                                GraphNode.value == source_node_value
                            ).limit(1)
                        )
                        parent_node = parent_result.scalar_one_or_none()
                        if parent_node:
                            edge_source_id = parent_node.id

                    # Deduplicate Edge: check if relationship already exists
                    existing_edge_result = await db.execute(
                        select(GraphEdge).where(
                            GraphEdge.investigation_id == investigation_id,
                            GraphEdge.source_node_id == edge_source_id,
                            GraphEdge.target_node_id == new_node.id,
                            GraphEdge.relationship == rel_type
                        ).limit(1)
                    )
                    existing_edge = existing_edge_result.scalar_one_or_none()

                    if not existing_edge:
                        new_edge = GraphEdge(
                            id=str(uuid.uuid4()),
                            investigation_id=investigation_id,
                            source_node_id=edge_source_id,
                            target_node_id=new_node.id,
                            relationship=rel_type,
                            label=tool_name,
                            weight=1.0,
                            source_tool=tool_name,
                            created_at=now
                        )
                        db.add(new_edge)
                        edges_added += 1
                        await db.flush()

                        # Broadcast new edge
                        await ws_manager.broadcast(investigation_id, {
                            "type": "EDGE_ADDED",
                            "data": GraphEdgeResponse.model_validate(new_edge).model_dump(mode="json")
                        })

                # Update counters
                investigation.node_count = (investigation.node_count or 0) + nodes_added
                investigation.edge_count = (investigation.edge_count or 0) + edges_added
                investigation.updated_at = now

                duration = time.time() - start_time

                # Log audit
                audit = AuditLog(
                    id=str(uuid.uuid4()),
                    investigation_id=investigation_id,
                    event_type="TOOL_EXECUTED",
                    details_json=json.dumps({
                        "tool": tool_name,
                        "target_node_id": target_node_id,
                        "target_value": target_node_value,
                        "status": "success",
                        "nodes_added": nodes_added,
                        "edges_added": edges_added,
                        "duration_seconds": duration,
                        "findings_count": len(findings)
                    }),
                    created_at=now
                )
                db.add(audit)
                await db.commit()

                # Broadcast completion
                await ws_manager.broadcast(investigation_id, {
                    "type": "TOOL_COMPLETED",
                    "data": {
                        "tool": tool_name,
                        "target_node_id": target_node_id,
                        "status": "success",
                        "nodes_added": nodes_added,
                        "edges_added": edges_added,
                        "timestamp": now.isoformat()
                    }
                })
                logger.info(f"Tool '{tool_name}' execution completed successfully in {duration:.2f}s")

            except Exception as e:
                logger.error(f"Error mapping tool '{tool_name}' results in DB: {e}", exc_info=True)
                await db.rollback()
                await _log_error(investigation_id, tool_name, str(e), target_node_id)

            
    finally:
        if task_entry in ACTIVE_TASKS[investigation_id]:
            ACTIVE_TASKS[investigation_id].remove(task_entry)
        if not ACTIVE_TASKS[investigation_id]:
            del ACTIVE_TASKS[investigation_id]


async def _log_error(investigation_id: str, tool_name: str, error_msg: str, target_node_id: str | None = None):
    """Logs the execution error to Database and broadcasts failure status to client."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    try:
        async with async_session() as db:
            audit = AuditLog(
                id=str(uuid.uuid4()),
                investigation_id=investigation_id,
                event_type="TOOL_FAILED",
                details_json=json.dumps({
                    "tool": tool_name,
                    "target_node_id": target_node_id,
                    "status": "failed",
                    "error": error_msg
                }),
                created_at=now
            )
            db.add(audit)
            await db.commit()
    except Exception as db_e:
        logger.error(f"Failed to log tool error to DB: {db_e}")

    await ws_manager.broadcast(investigation_id, {
        "type": "TOOL_COMPLETED",
        "data": {
            "tool": tool_name,
            "target_node_id": target_node_id,
            "status": "failed",
            "error": error_msg,
            "timestamp": now.isoformat()
        }
    })
