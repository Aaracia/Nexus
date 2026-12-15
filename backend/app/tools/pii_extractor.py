import logging
import asyncio
from typing import Any
import httpx
from app.tools.base import OsintTool
from app.core.text_extraction import extract_text

logger = logging.getLogger("pii_extractor")

class PiiExtractorTool(OsintTool):
    def __init__(self):
        self._analyzer = None

    @property
    def name(self) -> str:
        return "pii_extractor"

    @property
    def label(self) -> str:
        return "Presidio PII Extractor"

    @property
    def description(self) -> str:
        return "Scrape une page web et utilise Microsoft Presidio (NLP + Regex) pour extraire intelligemment des données (Email, Téléphone, Lieu, Nom)."

    @property
    def input_types(self) -> list[str]:
        return ["url", "social_profile"]

    @property
    def is_passive(self) -> bool:
        return True

    @property
    def docker_image(self) -> str | None:
        return None

    def _get_analyzer(self):
        if self._analyzer is None:
            # Import lazy pour ne pas ralentir le démarrage global si non utilisé
            from presidio_analyzer import AnalyzerEngine
            from presidio_analyzer.nlp_engine import NlpEngineProvider

            logger.info("[PII_EXTRACTOR] Loading Presidio NLP models (en + fr)...")
            # Le modèle anglais par défaut de Presidio produit des entités
            # LOCATION/PERSON aléatoires sur du texte français (ou toute autre
            # langue) — d'où le fr_core_news_md déjà présent dans l'image Docker
            # mais jamais branché. On enregistre les deux et on choisit la bonne
            # langue par page (cf. _detect_language).
            nlp_configuration = {
                "nlp_engine_name": "spacy",
                "models": [
                    {"lang_code": "en", "model_name": "en_core_web_lg"},
                    {"lang_code": "fr", "model_name": "fr_core_news_md"},
                ],
            }
            nlp_engine = NlpEngineProvider(nlp_configuration=nlp_configuration).create_engine()
            self._analyzer = AnalyzerEngine(nlp_engine=nlp_engine, supported_languages=["en", "fr"])
        return self._analyzer

    def _group_text_by_language(self, text: str) -> dict[str, str]:
        """
        Regroupe le texte par langue détectée, paragraphe par paragraphe.

        Une page peut être majoritairement anglaise mais contenir un encart
        légal en français (mentions RGPD, avertissement ANJ...) — se fier à
        la langue globale de la page (<html lang>) laisse ces fragments
        passer dans le mauvais modèle NLP, qui hallucine alors des entités
        n'importe quoi dessus. On détecte donc la langue par paragraphe et on
        analyse chaque groupe avec le bon modèle.
        """
        from langdetect import detect, LangDetectException

        chunks = [c.strip() for c in text.split("\n") if len(c.strip()) >= 20]
        if not chunks:
            return {"en": text} if text.strip() else {}

        groups: dict[str, list[str]] = {}
        for chunk in chunks:
            try:
                lang = detect(chunk)
            except LangDetectException:
                lang = "en"
            lang = lang if lang in ("en", "fr") else "en"
            groups.setdefault(lang, []).append(chunk)

        return {lang: "\n".join(parts) for lang, parts in groups.items()}

    async def execute(self, target: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        findings = []
        
        logger.info(f"[PII_EXTRACTOR] Scraping URL: {target}")
        
        try:
            # 1. Fetch Web Page (or PDF)
            async with httpx.AsyncClient(verify=False, timeout=15, follow_redirects=True) as client:
                headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"}
                # Ajout de cookies pour bypasser les pages de consentement (ex: YouTube)
                cookies = {"CONSENT": "YES+cb.20210328-17-p0.en+FX+408"}
                response = await client.get(target, headers=headers, cookies=cookies)
                response.raise_for_status()

        except Exception as e:
            logger.error(f"[PII_EXTRACTOR] Failed to fetch {target}: {e}")
            return findings

        # 2. Extract plain text (handles both HTML pages and PDF documents)
        try:
            text = extract_text(response)
            # Limit text size to avoid exploding memory on huge pages
            text = text[:50000]
        except Exception as e:
            logger.error(f"[PII_EXTRACTOR] Failed to parse content for {target}: {e}")
            return findings

        if not text:
            return findings

        # 3. Analyze with Presidio — once per language present on the page
        analyzer = self._get_analyzer()
        lang_groups = self._group_text_by_language(text)

        logger.info(f"[PII_EXTRACTOR] Analyzing {len(text)} chars across languages {list(lang_groups.keys())}...")

        # value -> local text contexts (used for per-entity AI relevance
        # scoring). A list, not a single string: the same value (e.g. a town
        # name mentioned both in an intro paragraph and, separately, right
        # next to the target's name in a credits list) can occur several
        # times at very different distances from the actual target mention —
        # keeping only the first occurrence's context risks discarding the
        # one instance that would have confirmed relevance.
        extracted_data: dict[str, dict[str, list[str]]] = {
            "email": {},
            "phone": {},
            "location": {},
            "person": {}
        }

        for lang, chunk_text in lang_groups.items():
            try:
                results = analyzer.analyze(
                    text=chunk_text,
                    entities=["EMAIL_ADDRESS", "PHONE_NUMBER", "LOCATION", "PERSON"],
                    language=lang,
                )
            except Exception as e:
                logger.error(f"[PII_EXTRACTOR] Presidio analysis failed ({lang}) on {target}: {e}")
                continue

            logger.info(f"[PII_EXTRACTOR] Found {len(results)} raw entities ({lang}) on {target}")

            for result in results:
                if result.score >= 0.6: # Confidence threshold
                    entity_value = chunk_text[result.start:result.end].strip()

                    # Cleanup and filtering
                    if len(entity_value) < 3 or len(entity_value) > 100:
                        continue

                    # Contexte LOCAL autour de cette entité précise, pas la
                    # page entière — sinon toutes les entités d'une même page
                    # héritent du même jugement IA ("cette page parle-t-elle
                    # de la cible ?") au lieu d'être jugées individuellement,
                    # et un seul vrai match fait passer tout le reste avec.
                    ctx_start = max(0, result.start - 400)
                    ctx_end = min(len(chunk_text), result.end + 400)
                    context = chunk_text[ctx_start:ctx_end]

                    if result.entity_type == "EMAIL_ADDRESS":
                        extracted_data["email"].setdefault(entity_value.lower(), []).append(context)
                    elif result.entity_type == "PHONE_NUMBER":
                        extracted_data["phone"].setdefault(entity_value, []).append(context)
                    elif result.entity_type == "LOCATION":
                        extracted_data["location"].setdefault(entity_value, []).append(context)
                    elif result.entity_type == "PERSON":
                        extracted_data["person"].setdefault(entity_value, []).append(context)

        def _merge_contexts(contexts: list[str]) -> str:
            """Dedupes and joins every occurrence's local context into one text."""
            seen: list[str] = []
            for c in contexts:
                if c not in seen:
                    seen.append(c)
            return "\n---\n".join(seen)

        # 4. Map to Findings (full_text = local context(s) around this
        # specific entity, not the whole page — see comment above on why)
        for email, contexts in extracted_data["email"].items():
            findings.append({
                "node": {
                    "node_type": "email",
                    "label": email,
                    "value": email,
                    "confidence": 0.9,
                    "metadata": {"source": "pii_extractor", "origin_url": target, "full_text": _merge_contexts(contexts)}
                },
                "relationship": "mentions_email"
            })

        for phone, contexts in extracted_data["phone"].items():
            findings.append({
                "node": {
                    "node_type": "phone",
                    "label": phone,
                    "value": phone,
                    "confidence": 0.8,
                    "metadata": {"source": "pii_extractor", "origin_url": target, "full_text": _merge_contexts(contexts)}
                },
                "relationship": "mentions_phone"
            })

        for loc, contexts in extracted_data["location"].items():
            if len(loc) > 3:
                findings.append({
                    "node": {
                        "node_type": "location",
                        "label": loc,
                        "value": loc,
                        "confidence": 0.6,
                        "metadata": {"source": "pii_extractor", "origin_url": target, "full_text": _merge_contexts(contexts)}
                    },
                    "relationship": "mentions_location"
                })

        logger.info(f"[PII_EXTRACTOR] Extracted {len(findings)} valid PII nodes from {target}")
        return findings
