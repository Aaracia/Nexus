from app.tools.base import OsintTool
from app.tools.maigret import MaigretTool
from app.tools.dorker import DorkerTool
from app.tools.pii_extractor import PiiExtractorTool
from app.tools.person_lookup import PersonLookupTool

# Dictionary containing registered tools
_tools: dict[str, OsintTool] = {
    "maigret": MaigretTool(),
    "dorker": DorkerTool(),
    "pii_extractor": PiiExtractorTool(),
    "person_lookup": PersonLookupTool(),
}


def get_tool(name: str) -> OsintTool | None:
    """Retrieve a tool instance by name."""
    return _tools.get(name.lower())


def list_tools() -> list[OsintTool]:
    """Get a list of all registered tools."""
    return list(_tools.values())


def list_tools_for_input(input_type: str) -> list[OsintTool]:
    """Filter tools based on supported input type."""
    return [t for t in _tools.values() if input_type in t.input_types]
