#!/usr/bin/env bash
# One-command launch for Nexus: makes sure Docker Desktop is running,
# builds/starts all services, and waits until the backend actually answers.
set -e

cd "$(dirname "$0")"

DOCKER_DESKTOP="/c/Program Files/Docker/Docker/Docker Desktop.exe"

echo "==> Checking Docker..."
if ! docker info >/dev/null 2>&1; then
  echo "Docker daemon not running — starting Docker Desktop..."
  if [ -f "$DOCKER_DESKTOP" ]; then
    "$DOCKER_DESKTOP" &
  else
    echo "Could not find Docker Desktop at: $DOCKER_DESKTOP"
    echo "Start it manually, then re-run this script."
    exit 1
  fi

  echo "Waiting for Docker to be ready (this can take a minute)..."
  until docker info >/dev/null 2>&1; do
    sleep 3
  done
fi
echo "Docker is ready."

echo "==> Building and starting containers..."
docker compose up -d --build

echo "==> Waiting for the backend to respond..."
until curl -s -m 3 http://localhost:8000/api/health >/dev/null 2>&1; do
  sleep 2
done

echo ""
echo "Nexus is up:"
echo "  Frontend:        http://localhost:5173"
echo "  Backend API docs: http://localhost:8000/docs"
echo ""
echo "Logs:  docker compose logs -f"
echo "Stop:  docker compose down"
