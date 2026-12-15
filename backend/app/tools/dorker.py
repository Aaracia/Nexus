import logging
import re
import time
from typing import Any
from ddgs import DDGS
from app.tools.base import OsintTool

logger = logging.getLogger("dorker")

# Domaines trop génériques pour être pertinents, on les rejette d'emblée.
# Note : les réseaux sociaux (Facebook, Instagram, LinkedIn, Twitter/X, Reddit)
# sont volontairement ABSENTS de cette liste — pour une recherche sur une
# personne, ce sont justement les résultats les plus utiles, pas du bruit.
_GENERIC_DOMAINS = {
    "google.com", "google.fr", "wikipedia.org", "amazon.com", "microsoft.com",
    "apple.com", "stackoverflow.com", "medium.com", "github.com",
    "gitlab.com", "t.co", "bit.ly", "tinyurl.com", "account.live.com",
    "login.microsoftonline.com", "accounts.google.com",
}

# Stopwords à exclure lors de la construction des keywords
_STOPWORDS = {
    "www", "http", "https", "com", "org", "net", "fr", "the", "and",
    "de", "le", "la", "les", "des", "pour", "avec",
}


def _extract_domain(url: str) -> str:
    """Extrait le domaine principal d'une URL."""
    m = re.match(r'https?://([^/]+)', url)
    return m.group(1).lower() if m else ""


def _is_generic_url(url: str) -> bool:
    """Retourne True si l'URL appartient à un domaine générique non pertinent."""
    domain = _extract_domain(url)
    for generic in _GENERIC_DOMAINS:
        if domain == generic or domain.endswith("." + generic):
            return True
    return False


def _build_mandatory_keywords(root_target: str) -> list[str]:
    """
    Construit la liste des mots-clés OBLIGATOIRES depuis la cible racine.
    Tous ces mots-clés doivent être présents dans le snippet/titre pour que
    le résultat soit conservé.
    Pour un email : ['jf39', 'live'] sont obligatoires.
    Pour un domaine : ['adobe'] est obligatoire.
    """
    raw = re.split(r'[@.\-_\[\]\s/]+', root_target.lower())
    return [
        p.strip() for p in raw
        if len(p.strip()) > 3 and p.strip() not in _STOPWORDS
    ]


def _build_search_terms(target: str, parent_value: str | None) -> dict[str, Any]:
    """
    Décompose intelligemment le nœud cible pour construire les termes de recherche.
    
    Pour un nœud leak comme "jf39@live.fr [adobe.com]" :
    - email_part = "jf39@live.fr"  (obligatoire dans les requêtes)
    - domain_part = "adobe.com"    (le contexte de la fuite)
    - root_email = "jf39@live.fr"  (le nœud racine de l'enquête)
    """
    # Extrait la partie entre crochets si présente (ex: [adobe.com])
    bracket = re.search(r'\[([^\]]+)\]', target)
    bracket_content = bracket.group(1) if bracket else None

    # La vraie valeur principale sans les métadonnées
    clean_main = re.sub(r'\s*\[.*?\]\s*', '', target).strip()

    # Détermine le root email (via parent ou la valeur elle-même)
    root_email = None
    if parent_value and "@" in parent_value:
        root_email = re.sub(r'\s*\[.*?\]\s*', '', parent_value).strip()
    elif "@" in clean_main:
        root_email = clean_main

    return {
        "main": clean_main,             # La valeur principale (ex: "jf39@live.fr")
        "bracket": bracket_content,     # Le contexte entre crochets (ex: "adobe.com")
        "root_email": root_email,       # L'email racine de l'enquête
    }


class DorkerTool(OsintTool):
    @property
    def name(self) -> str:
        return "dorker"

    @property
    def label(self) -> str:
        return "Dork Search"

    @property
    def description(self) -> str:
        return "Recherche de documents, fuites, ou pages associées via DuckDuckGo (OSINT passif)."

    @property
    def input_types(self) -> list[str]:
        return ["username", "email", "leak", "url", "social_profile", "person"]

    @property
    def docker_image(self) -> str | None:
        return None

    def build_command(self, target: str, options: dict[str, Any] | None = None) -> list[str]:
        return []

    def parse_output(self, stdout: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        return []

    def _result_contains_mandatory_terms(
        self, result: dict, mandatory_terms: list[str]
    ) -> tuple[bool, list[str]]:
        """
        Vérifie que le résultat DDG contient TOUS les termes obligatoires.
        
        Un terme est "trouvé" s'il est présent dans le titre OU le snippet.
        Si un seul terme obligatoire est absent → résultat rejeté.
        """
        text = (
            result.get("title", "") + " " + result.get("body", "")
        ).lower()

        matched = [t for t in mandatory_terms if t in text]
        missing = [t for t in mandatory_terms if t not in text]

        # Strict: tous les termes obligatoires doivent être présents
        all_present = len(missing) == 0
        return all_present, matched

    async def execute(self, target: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        findings = []
        parent_value = options.get("parent_node_value") if options else None

        # --- Décompose le nœud cible ---
        terms = _build_search_terms(target, parent_value)
        main = terms["main"]
        bracket = terms["bracket"]
        root_email = terms["root_email"]

        # --- Construit les termes OBLIGATOIRES pour le filtrage ---
        # On exige que l'email racine (ou les mots-clés du main) soit dans chaque résultat
        if root_email:
            # Pour un email, on exige la partie locale ET le domaine local (ex: "jf39" et "live")
            mandatory_terms = _build_mandatory_keywords(root_email)
        else:
            mandatory_terms = _build_mandatory_keywords(main)

        logger.info(f"[DORKER] Target: '{target}' | main='{main}' | bracket='{bracket}' | mandatory={mandatory_terms}")

        # --- Construit les requêtes DDG ---
        dorks = []

        if bracket:
            # Nœud leak : "jf39@live.fr [adobe.com]"
            # On cherche l'email ET le nom de la fuite
            dorks = [
                f'"{main}" "{bracket}"',
                f'"{main}" "{bracket}" (dump OR breach OR database OR "data breach")',
                f'"{main}" "{bracket}" ftype:txt OR ftype:sql OR ftype:csv',
            ]
        elif "@" in main:
            # Email simple
            dorks = [
                f'"{main}" ("password" OR "hash" OR "leak" OR "dump")',
                f'"{main}" (breach OR database OR "data breach")',
                f'"{main}" ftype:txt OR ftype:sql OR ftype:csv',
            ]
        elif main.startswith("http"):
            clean = main.replace("https://", "").replace("http://", "")
            dorks = [
                f'inbody:"{clean}"',
                f'site:{clean} (admin OR login OR password OR config)',
            ]
        else:
            # Username ou autre (personne)
            # On ajoute un '+' devant chaque mot pour forcer DuckDuckGo à utiliser un AND strict (équivalent Google sans guillemets)
            plus_main = " ".join([f"+{w}" for w in main.split()])
            dorks = [
                f'{plus_main}',
                f'{plus_main} (account OR profile OR username)',
                f'{plus_main} ftype:log OR ftype:env OR ftype:txt',
            ]

        # --- Lance les recherches ---
        # 5 résultats/requête filtrait beaucoup trop par rapport à une simple
        # recherche Google (qui montre facilement 10+ résultats pertinents).
        MAX_RESULTS_PER_DORK = 12

        try:
            with DDGS(timeout=20) as ddgs:
                for dork in dorks:
                    logger.info(f"[DORKER] Query: {dork}")
                    try:
                        # DDGS.text is sync, so we run it in a thread to not block the event loop
                        import asyncio
                        # ddgs defaults to backend="auto", which shuffles across 11+
                        # different search engines (Google, Bing, Yahoo, Yandex, Brave,
                        # Mojeek...) and queries a random subset each call — this is why
                        # two runs of the exact same dork could return completely
                        # different results. Pinning to "bing" (tested: consistently
                        # returns results, unlike a lone "google" pin which gets blocked
                        # outright) makes results comparable run-to-run, like a human
                        # repeatedly searching the same engine.
                        results = await asyncio.to_thread(
                            ddgs.text, dork, backend="bing", max_results=MAX_RESULTS_PER_DORK
                        )
                        await asyncio.sleep(2) # Avoid aggressive rate limiting
                    except Exception as e:
                        logger.warning(f"[DORKER] DDG query failed: {e}")
                        await asyncio.sleep(5)
                        continue

                    if not results:
                        continue

                    for r in results:
                        url = r.get("href", "")
                        title = r.get("title", "Unknown")

                        if not url:
                            continue

                        # Rejet immédiat des domaines génériques
                        if _is_generic_url(url):
                            logger.debug(f"[DORKER] Rejected (generic domain): {url}")
                            continue

                        # Plus de validation stricte sur le snippet (on laisse passer même si le résumé est incomplet)
                        _, matched = self._result_contains_mandatory_terms(r, mandatory_terms)

                        logger.info(f"[DORKER] Accepted: {url} | matched={matched}")

                        findings.append({
                            "node": {
                                "node_type": "url",
                                "label": title[:40] + "..." if len(title) > 40 else title,
                                "value": url,
                                "confidence": min(0.4 + 0.15 * len(matched), 0.95),
                                "metadata": {
                                    "source": "dorker",
                                    "query": dork,
                                    "snippet": r.get("body", ""),
                                    "relevance_score": len(matched),
                                    "matched_keywords": matched,
                                    "mandatory_terms": mandatory_terms,
                                }
                            },
                            "relationship": "found_via_dork"
                        })

                    await asyncio.sleep(1.5)

        except Exception as e:
            logger.error(f"[DORKER] Unexpected error: {e}")

        # Déduplique par URL
        unique: list[dict] = []
        seen: set[str] = set()
        for f in findings:
            val = f["node"]["value"]
            if val not in seen:
                seen.add(val)
                unique.append(f)

        logger.info(f"[DORKER] Done: {len(unique)} unique relevant results kept for '{target}'")
        return unique
