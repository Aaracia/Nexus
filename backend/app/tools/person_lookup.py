import logging
from typing import Any

import httpx

from app.tools.base import OsintTool

logger = logging.getLogger("person_lookup")

# Wikipedia's API returns an empty body (not even valid JSON) without a
# descriptive User-Agent, per their API etiquette policy.
_WIKI_HEADERS = {"User-Agent": "Nexus/1.0 (OSINT investigation tool; contact: local)"}


def _normalize(name: str) -> str:
    return " ".join(name.lower().split())


class PersonLookupTool(OsintTool):
    """
    Checks whether the target is a notable person with their own Wikipedia
    page. Free, official API, no bot-blocking — unlike most "people search"
    sites (FamilyTreeNow, Whitepages...) which sit behind Cloudflare and
    aren't realistically scrapable.
    """

    @property
    def name(self) -> str:
        return "person_lookup"

    @property
    def label(self) -> str:
        return "Person Lookup (Wikipedia)"

    @property
    def description(self) -> str:
        return "Vérifie si la cible correspond à une personne notable ayant une page Wikipedia."

    @property
    def input_types(self) -> list[str]:
        return ["person"]

    @property
    def docker_image(self) -> str | None:
        return None

    def build_command(self, target: str, options: dict[str, Any] | None = None) -> list[str]:
        return []

    def parse_output(self, stdout: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        return []

    async def execute(self, target: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        findings: list[dict[str, Any]] = []

        try:
            async with httpx.AsyncClient(timeout=10, headers=_WIKI_HEADERS) as client:
                response = await client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={
                        "action": "opensearch",
                        "search": target,
                        "limit": 5,
                        "format": "json",
                    },
                )
                response.raise_for_status()
                data = response.json()
        except Exception as e:
            logger.error(f"[PERSON_LOOKUP] Wikipedia query failed for '{target}': {e}")
            return findings

        titles = data[1] if len(data) > 1 else []
        urls = data[3] if len(data) > 3 else []
        target_norm = _normalize(target)

        for title, url in zip(titles, urls):
            # Wikipedia's opensearch does fuzzy/prefix matching — it will
            # happily suggest "John Smithson" for a search of "John
            # Smith". Only accept an exact (normalized) name match.
            if _normalize(title) == target_norm:
                logger.info(f"[PERSON_LOOKUP] Exact Wikipedia match for '{target}': {url}")
                findings.append({
                    "node": {
                        "node_type": "url",
                        "label": f"Wikipedia: {title}",
                        "value": url,
                        "confidence": 0.9,
                        "metadata": {"source": "person_lookup"},
                    },
                    "relationship": "has_wikipedia_page",
                })
            else:
                logger.info(f"[PERSON_LOOKUP] Discarding near-miss '{title}' for target '{target}'")

        return findings
