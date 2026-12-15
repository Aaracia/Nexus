"""
Relevance Engine — Moteur d'analyse IA pour l'Auto Scan.

Ce module évalue la pertinence de chaque nœud découvert lors d'un scan OSINT
pour décider si l'on doit continuer à creuser (profondeur > 0) ou non.
Il utilise un système de scoring multi-critères basé sur :
- La qualité et la spécificité du type de nœud
- La présence des mots-clés de la cible initiale dans la valeur
- La fiabilité de l'outil source
- Des heuristiques de validation (format email, format IP, etc.)
"""

import re
import logging
import httpx
from typing import Any

logger = logging.getLogger("relevance_engine")

# --- Poids par type de nœud ---
# Les types très spécifiques (email, username) sont plus pertinents que des URLs génériques
NODE_TYPE_WEIGHT = {
    "email": 1.0,
    "username": 1.0,
    "social_profile": 0.90,
    "phone": 0.75,
    "location": 0.70,
    "url": 0.30,   # Les URLs sont le bruit le plus fréquent
}

# --- Fiabilité des outils sources ---
TOOL_RELIABILITY = {
    "maigret": 0.85,     # Maigret teste les pages
    "dorker": 0.40,      # DDG retourne beaucoup de bruit
    "pii_extractor": 0.75,
    "manual": 1.0,
}

# --- Regex de validation par type ---
TYPE_VALIDATORS = {
    "email": re.compile(r'^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$'),
    "url": re.compile(r'^https?://'),
    "phone": re.compile(r'^\+?[\d\s\-]{7,}$'),
}

def _extract_root_keywords(original_target: str) -> set[str]:
    """Extrait les mots-clés significatifs de la cible racine de l'enquête."""
    stopwords = {"www", "http", "https", "com", "org", "net", "fr", "the", "and", "de", "le"}
    raw = re.split(r'[@.\-_\[\]\s/]+', original_target.lower())
    return {w for w in raw if len(w) > 2 and w not in stopwords}


def _validate_format(node_type: str, value: str) -> bool:
    """Vérifie que la valeur correspond au format attendu du type."""
    validator = TYPE_VALIDATORS.get(node_type)
    if validator is None:
        return True  # Pas de validateur → on accepte
    return bool(validator.match(value.strip()))


def score_node(
    node: dict[str, Any],
    original_target: str,
    root_keywords: set[str] | None = None,
) -> tuple[float, str]:
    """
    Score un nœud découvert et retourne (score, explication).
    
    Score entre 0.0 et 1.0 :
    - >= 0.65 : Pertinent, on continue à creuser
    - 0.40-0.64 : Ambigu, on stocke mais on ne creuse pas
    - < 0.40 : Non pertinent, on rejette
    
    Retourne un tuple (score: float, reason: str).
    """
    node_type = node.get("node_type", "url")
    value = node.get("value", "")
    source_tool = node.get("source_tool") or node.get("metadata", {}).get("source", "")
    confidence = float(node.get("confidence", 0.7))
    meta = node.get("metadata", {})

    reasons = []
    score = 0.0

    # 1. Score de base par type de nœud
    type_score = NODE_TYPE_WEIGHT.get(node_type, 0.2)
    score += type_score * 0.35
    reasons.append(f"type={node_type}({type_score:.2f})")

    # 2. Fiabilité de l'outil source
    tool_score = TOOL_RELIABILITY.get(source_tool, 0.5)
    score += tool_score * 0.25
    reasons.append(f"tool={source_tool}({tool_score:.2f})")

    # 3. Confiance déclarée par l'outil
    score += confidence * 0.10

    # 4. Correspondance avec les mots-clés de la cible racine
    if root_keywords is None:
        root_keywords = _extract_root_keywords(original_target)
    
    value_lower = value.lower()
    matched = [kw for kw in root_keywords if kw in value_lower]
    if matched:
        keyword_boost = min(len(matched) / max(len(root_keywords), 1), 1.0)
        score += keyword_boost * 0.20
        reasons.append(f"keywords_matched={matched}")

    # 5. Validation de format
    if _validate_format(node_type, value):
        score += 0.10
        reasons.append("format_valid")
    else:
        score -= 0.15
        reasons.append("format_invalid")

    # 6. Pénalités
    # Pénalité : résultat qui ne contient qu'une partie du nom (ex: "Jane Smithson"
    # ne matche que "smithson", pas "jane" — probablement une personne différente).
    # S'applique aux profils sociaux (Maigret) ET aux URLs (Dorker) : ce risque de
    # confusion existe pour les deux, pas seulement pour les profils sociaux.
    if node_type in ("social_profile", "url") and len(root_keywords) > 1 and len(matched) < len(root_keywords):
        score -= 0.50
        reasons.append("PENALTY:partial_name_match")

    # Valeur trop courte (probablement un artefact)
    if len(value) < 4:
        score -= 0.30
        reasons.append("PENALTY:too_short")

    # Score de pertinence Dorker déjà calculé
    relevance_score = meta.get("relevance_score", None)
    if relevance_score is not None:
        # Normalise le score DDG sur 5 → 0.0/1.0
        dork_boost = min(relevance_score / 5.0, 1.0) * 0.15
        score += dork_boost
        reasons.append(f"dork_relevance={relevance_score}/5")

    score = max(0.0, min(1.0, score))
    explanation = " | ".join(reasons)
    
    return round(score, 3), explanation


def decide_action(score: float) -> str:
    """Traduit le score en décision."""
    if score >= 0.65:
        return "RECURSE"   # Pertinent → on creuse
    elif score >= 0.40:
        return "KEEP"      # Ambigu → on garde sur le graphe mais on ne creuse pas
    else:
        return "DISCARD"   # Non pertinent → on supprime du graphe

async def score_node_async(
    node: dict[str, Any],
    original_target: str,
    root_keywords: set[str] | None = None,
) -> tuple[float, str]:
    # Score de base
    base_score, base_reason = score_node(node, original_target, root_keywords)
    
    meta = node.get("metadata", {})
    full_text = meta.get("full_text", "")
    
    if not full_text:
        return base_score, base_reason
        
    # Texte présent -> Appel Ollama
    # full_text est déjà du texte propre (extrait via BeautifulSoup, pas du
    # HTML brut). Mesuré en conditions réelles : ce CPU traite le prompt à
    # ~70 tokens/s, et certaines pages tokenisent bien plus densément que
    # prévu (jusqu'à ~1.3 char/token sur du contenu dense) — 24000 caractères
    # a produit des prompts de 16-19k tokens, tronqués par Ollama à 8192 et
    # prenant ~117s à traiter, largement au-delà de notre timeout. 8000
    # caractères couvre encore très largement une page réelle (le cas
    # juste-ici.fr testé avait sa mention pertinente au caractère 2865/5159)
    # tout en gardant un temps de traitement raisonnable dans le pire cas.
    truncated_text = full_text[:8000]

    # Un score de confiance nuancé (0.0-1.0) s'est avéré peu fiable sur les
    # petits modèles locaux testés (gemma3:1b, llama3.2, qwen2.5:1.5b) : le
    # même contenu recevait des scores très différents d'un appel à l'autre,
    # parfois contredisant leur propre justification textuelle. Une question
    # binaire OUI/NON, avec quelques exemples et température à 0, s'est
    # montrée nettement plus fiable et reproductible (validé manuellement).
    prompt = f"""You are a precise fact-checker verifying if a webpage genuinely discusses a specific named individual, for an OSINT investigation.

Rule: Answer YES only if the text explicitly names THIS EXACT person (exact first+last name, not just a similar-sounding or partially-matching name) in a meaningful way.

Example 1:
Target: John Smith
Text: Country list: France, Germany, Italy, Japan. Select your country to continue.
Answer: NO

Example 2:
Target: John Smith
Text: John Smith graduated from Lincoln High School in 2019, alongside classmates Amy Chen and Mark Ortiz.
Answer: YES

Example 3:
Target: John Smith
Text: To reset your router, hold the power button for 10 seconds. If using Chrome or Firefox, clear your cache first.
Answer: NO

Example 4:
Target: John Smith
Text: Jon Smyth recently joined the marketing team at Acme Corp as a senior consultant.
Answer: NO (different name, not an exact match)

Now evaluate:
Target: {original_target}
Text: {truncated_text}
Answer with ONLY one word: YES or NO."""

    try:
        # 120s headroom: worst observed case was ~117s for a full 8192-token
        # prompt on this CPU (~70 tok/s) before the char-limit reduction above.
        async with httpx.AsyncClient(timeout=120.0) as client:
            response = await client.post(
                "http://ollama:11434/api/generate",
                json={
                    "model": "gemma3:4b",
                    "prompt": prompt,
                    "stream": False,
                    "options": {"num_ctx": 8192, "temperature": 0}
                }
            )

            if response.status_code == 200:
                data = response.json()
                reply = data.get("response", "").strip().upper()
                if "YES" in reply or "NO" in reply:
                    is_match = "YES" in reply
                    ai_score = 1.0 if is_match else 0.0
                    final_score = (base_score * 0.3) + (ai_score * 0.7)
                    verdict = "confirms" if is_match else "does not confirm"
                    return final_score, f"Ollama({verdict} target mention) | {base_reason}"
    except Exception as e:
        logger.error(f"Ollama API error: {e}")

    return base_score, base_reason
