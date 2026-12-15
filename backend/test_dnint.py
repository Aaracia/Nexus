import asyncio
import sys
import logging

# Setup basic logging to see errors
logging.basicConfig(level=logging.INFO)

from app.tools.urlscan import URLScanTool
from app.tools.osint_sh import OsintShTool
from app.tools.leakix import LeakIXTool
from app.tools.hackertarget import HackerTargetTool
from app.tools.wappalyzer import WappalyzerTool
from app.tools.cert_transparency import CertTransparencyTool
from app.tools.whois_recon import WhoisReconTool
from app.tools.email_analyzer import EmailAnalyzerTool
from app.tools.wayback import WaybackTool

async def test_target(target="tesla.com"):
    print(f"=== TESTING DNINT TOOLS ON: {target} ===")
    
    try:
        print("\n--- 1. URLScan.io ---")
        res = await URLScanTool().execute(target)
        print(f"  OK - Found {len(res)} items")
        for r in res[:3]:
            print(f"      - {r['node']['node_type']}: {r['node']['label']}")
    except Exception as e: print(f"ERROR: {e}")
        
    try:
        print("\n--- 2. HackerTarget ---")
        res = await HackerTargetTool().execute(target)
        print(f"  OK - Found {len(res)} items")
    except Exception as e: print(f"ERROR: {e}")
    
    try:
        print("\n--- 3. Wappalyzer (Native) ---")
        res = await WappalyzerTool().execute(target)
        print(f"  OK - Found {len(res)} items")
        for r in res[:3]:
            print(f"      - {r['node']['node_type']}: {r['node']['label']}")
    except Exception as e: print(f"ERROR: {e}")
        
    try:
        print("\n--- 4. OSINT.SH ---")
        res = await OsintShTool().execute(target)
        print(f"  OK - Found {len(res)} items")
    except Exception as e: print(f"ERROR: {e}")
    
    try:
        print("\n--- 5. LeakIX ---")
        res = await LeakIXTool().execute(target, {"target_node_type": "domain"})
        print(f"  OK - Found {len(res)} items")
    except Exception as e: print(f"ERROR: {e}")
    
    try:
        print("\n--- 6. Cert Transparency (crt.sh) ---")
        res = await CertTransparencyTool().execute(target)
        print(f"  OK - Found {len(res)} items")
    except Exception as e: print(f"ERROR: {e}")
    
    try:
        print("\n--- 7. WHOIS ---")
        res = await WhoisReconTool().execute(target)
        print(f"  OK - Found {len(res)} items")
    except Exception as e: print(f"ERROR: {e}")

    try:
        print("\n--- 8. Wayback Machine (Native) ---")
        res = await WaybackTool().execute(target)
        print(f"  OK - Found {len(res)} items")
        for r in res:
            print(f"      - {r['node']['node_type']}: {r['node']['label']}")
    except Exception as e: print(f"ERROR: {e}")

if __name__ == "__main__":
    asyncio.run(test_target())
