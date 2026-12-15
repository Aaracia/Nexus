from abc import ABC, abstractmethod
from typing import Any


class OsintTool(ABC):
    """Abstract base class for all OSINT tools."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Unique identifier of the tool (e.g., 'maigret')."""
        pass

    @property
    @abstractmethod
    def label(self) -> str:
        """Display label of the tool (e.g., 'Maigret')."""
        pass

    @property
    @abstractmethod
    def description(self) -> str:
        """Description of what the tool does."""
        pass

    @property
    @abstractmethod
    def input_types(self) -> list[str]:
        """List of supported input node types (e.g., ['username'])."""
        pass

    @property
    def is_docker(self) -> bool:
        """Returns True if this tool runs via Docker. Override to False for native Python tools."""
        return True

    @property
    def docker_image(self) -> str | None:
        """Docker image name to run this tool. Return None if it runs natively."""
        return None

    def build_command(self, target: str, options: dict[str, Any] | None = None) -> list[str]:
        """Build command line arguments for the Docker container."""
        return []

    def parse_output(self, stdout: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """Parse stdout from the container execution."""
        return []

    async def execute(self, target: str, options: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """Execute tool natively (for non-Docker tools). Override this method in native tools."""
        return []
