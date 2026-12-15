import re
from typing import Any
from app.tools.base import OsintTool

class MaigretTool(OsintTool):
    @property
    def name(self) -> str:
        return "maigret"

    @property
    def label(self) -> str:
        return "Maigret"

    @property
    def description(self) -> str:
        return "Recherche avancée d'un pseudo sur plus de 3000 sites avec extraction de métadonnées."

    @property
    def input_types(self) -> list[str]:
        return ["username", "person"]

    @property
    def docker_image(self) -> str:
        # Utilise l'image officielle Maigret
        return "soxoj/maigret:latest"

    def build_command(self, target: str, options: dict[str, Any] | None = None) -> list[str]:
        # -a: all sites, --timeout: avoid hanging too long on dead sites
        # We limit to top 300 sites to avoid execution taking 10 minutes and reduce false positives
        from app.tools.permutator import generate_username_permutations

        target_type = options.get("target_node_type", "username") if options else "username"

        if target_type == "person":
            perms = generate_username_permutations(target)
            targets = [p["value"] for p in perms]
            if options is not None:
                options["permutations"] = perms
        else:
            targets = [target]
            if " " in target:
                targets = [
                    target.replace(" ", ""),
                    target.replace(" ", "."),
                    target.replace(" ", "_")
                ]

        # --no-recursion: Maigret otherwise extracts "similar" usernames/IDs
        # found on matched pages (e.g. a bio mentioning another handle) and
        # keeps searching those too — for a common first name like "jane"
        # this cascades into dozens of unrelated people. We only want results
        # for the exact permutations we asked for.
        return ["--timeout", "10", "--top-sites", "300", "--no-recursion"] + targets

    def parse_output(self, stdout: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        findings = []
        target_name = options.get("target_node_value", "Unknown Target") if options else "Unknown Target"

        confidence_map = {}
        if options and "permutations" in options:
            for p in options["permutations"]:
                confidence_map[p["value"]] = p["weight"]

        MAJOR_PLATFORMS = {
            "instagram", "facebook", "twitter", "x", "linkedin", "github",
            "youtube", "tiktok", "reddit", "pinterest", "spotify", "gitlab",
            "telegram", "twitch", "snapchat", "discord", "behance", "dribbble",
            "medium", "vimeo", "soundcloud", "flickr", "quora", "vk", "tumblr",
            "wordpress", "blogger", "patreon", "kickstarter", "vsco", "strava",
            "tinder", "okcupid", "bumble", "wikipedia", "gravatar", "keybase",
            "linktree", "myspace", "roblox", "steam", "xbox", "playstation",
            "hackernews", "stackoverflow", "producthunt", "dailymotion",
            "askfm", "imgur", "wattpad", "deviantart", "goodreads", "foursquare"
        }

        pattern = re.compile(r"\[\+\]\s+([^:]+):\s+(https?://[^\s]+)", re.IGNORECASE)

        platforms_found = {}

        for line in stdout.splitlines():
            match = pattern.search(line)
            if match:
                platform = match.group(1).strip().capitalize()
                url = match.group(2).strip()
                if platform not in platforms_found:
                    platforms_found[platform] = []
                platforms_found[platform].append(url)

        for platform, urls in platforms_found.items():
            is_major = platform.lower() in MAJOR_PLATFORMS

            for url in urls:
                # Try to guess the username from the URL to apply the right weight
                username_match = url.strip('/').split('/')[-1]
                base_weight = confidence_map.get(username_match, 1.0) if confidence_map else 1.0

                # Combine major platform bonus with the base weight
                final_confidence = base_weight * (1.0 if is_major else 0.8)

                findings.append({
                    "node": {
                        "node_type": "social_profile",
                        "label": f"{platform}: {username_match or url}",
                        "value": url,
                        "confidence": final_confidence,
                        "metadata": {
                            "platform": platform.lower()
                        }
                    },
                    "relationship": "has_profile"
                })

        return findings
