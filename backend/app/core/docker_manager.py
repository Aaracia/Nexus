import asyncio
import logging
from typing import Any

import docker
import docker.errors

logger = logging.getLogger("docker_manager")


class DockerManager:
    """Manages spawning, execution, and cleanup of transient tool containers."""

    def __init__(self):
        self._client = None

    def _get_client(self) -> docker.DockerClient:
        if self._client is None:
            # Connect to local docker daemon socket
            self._client = docker.from_env()
        return self._client

    def _pull_image_if_missing(self, client: docker.DockerClient, image: str):
        """Pulls the specified docker image if not present locally."""
        try:
            client.images.get(image)
        except docker.errors.ImageNotFound:
            logger.info(f"Image '{image}' not found locally. Pulling...")
            client.images.pull(image)
            logger.info(f"Successfully pulled image '{image}'")

    def _execute_container(
        self, image: str, command: list[str], timeout_sec: int = 60,
        log_callback: Any = None, loop: Any = None
    ) -> str:
        """Synchronous run code executed in worker thread."""
        client = self._get_client()
        self._pull_image_if_missing(client, image)

        # Start container
        logger.info(f"Running image '{image}' with command: {' '.join(command)}")
        container = client.containers.run(
            image=image,
            command=command,
            detach=True,
            network_mode="bridge",  # isolation
        )

        import requests
        import time
        try:
            if log_callback and loop:
                # Stream logs in real-time
                start_time = time.time()
                full_stdout = []
                try:
                    for line in container.logs(stream=True, stdout=True, stderr=False):
                        if time.time() - start_time > timeout_sec:
                            logger.warning(f"Container '{image}' timed out during streaming.")
                            break
                        decoded_line = line.decode('utf-8', errors='ignore').strip()
                        if decoded_line:
                            full_stdout.append(decoded_line)
                            # Schedule callback safely on the async loop
                            asyncio.run_coroutine_threadsafe(log_callback(decoded_line), loop)
                except Exception as e:
                    logger.error(f"Error streaming logs: {e}")

                try:
                    # Wait for container to exit gracefully
                    container.wait(timeout=5)
                except Exception:
                    pass

                return "\n".join(full_stdout)
            else:
                # Wait for execution with timeout
                result = container.wait(timeout=timeout_sec)
                status_code = result.get("StatusCode", 0)

                # Get logs
                stdout = container.logs(stdout=True, stderr=False).decode("utf-8", errors="ignore")
                stderr = container.logs(stdout=False, stderr=True).decode("utf-8", errors="ignore")

                if status_code != 0 and status_code != 1:  # some tools return exit code 1 if findings, don't raise error
                    logger.warning(f"Container exited with code {status_code}. Stderr: {stderr}")

                return stdout
        except (requests.exceptions.ReadTimeout, requests.exceptions.ConnectionError) as e:
            if isinstance(e, requests.exceptions.ConnectionError) and "Read timed out" not in str(e):
                raise e # Real connection error

            logger.warning(f"Container '{image}' timed out after {timeout_sec}s. Stopping and retrieving partial logs...")
            try:
                container.stop(timeout=5)
            except Exception:
                pass
            
            # Get whatever logs were produced before timeout
            stdout = container.logs(stdout=True, stderr=False).decode("utf-8", errors="ignore")
            return stdout
        except docker.errors.ContainerError as ce:
            logger.error(f"ContainerError running tool: {ce}")
            raise RuntimeError(f"Container execution error: {ce.stderr.decode('utf-8')}")
        except docker.errors.APIError as ae:
            logger.error(f"APIError contacting Docker: {ae}")
            raise RuntimeError(f"Docker API error: {ae.explanation}")
        except Exception as e:
            logger.error(f"Unexpected error running container: {e}")
            raise e
        finally:
            # Ensure container is destroyed
            try:
                container.remove(force=True)
            except Exception:
                pass

    async def run_container(
        self, image: str, command: list[str], timeout_sec: int = 60,
        on_log: Any = None
    ) -> str:
        """Async wrapper around container execution to keep loop active."""
        loop = asyncio.get_running_loop() if on_log else None
        try:
            return await asyncio.to_thread(self._execute_container, image, command, timeout_sec, on_log, loop)
        except RuntimeError as re:
            raise re
        except Exception as e:
            raise RuntimeError(f"Docker execution failed: {str(e)}")

docker_manager = DockerManager()
