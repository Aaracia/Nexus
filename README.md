# 🔍 Nexus

An automated OSINT investigation tool focused on **person reconnaissance**: an interactive knowledge graph (Bezier curve rendering), a step-by-step playbook engine, and a small set of person-focused tools (Maigret, Dorker, PII Extractor).

In practice, you give it a starting point (a name, username, email or phone), the playbook chains a few open-source tools to find related accounts and mentions, an **AI relevance scorer running on a local LLM** filters out false positives, and every confirmed finding is drawn on a live knowledge graph you can explore. **Everything runs 100% locally** — no paid API, no data leaves your machine.

![Nexus — investigation workspace with the interactive knowledge graph](docs/screenshot.png)

> **Portfolio / showcase project.** It demonstrates a full-stack, local-first architecture: async FastAPI orchestration with background workers and WebSocket updates, a custom HTML5 Canvas knowledge graph, a playbook engine, and local LLM scoring via Ollama. The screenshot above uses **fictional sample data**.

> **Responsible use.** For authorized use only — assessing your own online footprint, consenting subjects, or engagements you are explicitly authorized to perform. Do not use it to profile or target anyone without a lawful basis.

> This project's scope was deliberately narrowed to person investigations, the playbook engine, and the tools the playbook uses. Everything else (infrastructure/domain recon tools, the recursive auto-scan engine, Postgres, Neo4j) was removed to keep the codebase small and easy to pick back up.

---

## 🛠️ Technology Stack

- **Frontend:** React + Vite + Zustand (custom Canvas engine for Bezier curve relationship rendering).
- **Backend:** FastAPI (Async Python) + SQLite/SQLAlchemy.
- **AI Scoring:** Ollama (local LLM) used by the relevance engine to score playbook findings.
- **Isolation:** Docker & Docker Compose for orchestration.

---

## 🧩 Scope

- **Investigation targets:** `person`, `username`, `email`, `phone`.
- **Playbook:** `person_recon_base` — a 4-step scenario (web search → PII extraction → social profile discovery → PII extraction on profiles).
- **Tools used by the playbook:**
  - **Maigret** (Docker) — social profile discovery from a username across 3000+ sites.
  - **Dorker** (native) — DuckDuckGo dork search for mentions/leaks.
  - **PII Extractor** (native, Presidio NLP) — extracts email/phone/location/person entities from scraped pages.
- **Findings validation:** before a profile/URL is added to the graph, the orchestrator checks it actually exists — a real HTTP 404, or a platform-specific check for sites that otherwise serve an identical bot-check page whether the account is real or not (YouTube, GitLab, Twitch, Medium, Instagram, Twitter/X, Pinterest). Reddit currently has no reliable unauthenticated check, so its findings are left unvalidated (kept) rather than risk dropping a real profile.

---

## 🚀 Setup & Execution

You can run Nexus using **Docker** (recommended) or **Locally**.

### Method A: Docker Compose (All-in-One)

Ensure you have [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running.

1. **Configure Environment:**
   Copy the template environment file:
   ```bash
   cp .env.example .env
   ```

2. **Launch Services:**
   Run the following command at the root of the project:
   ```bash
   docker-compose up --build
   ```

3. **Access Services:**
   - **Frontend UI:** [http://localhost:5173](http://localhost:5173)
   - **Backend API Docs:** [http://localhost:8000/docs](http://localhost:8000/docs)

### Method B: Local Development Setup (Manual)

If you want to run the project without Docker, you can run the backend and frontend services separately.

#### 1. Backend Setup
- Navigate to the `backend/` directory.
- Create a virtual environment and install dependencies:
  ```bash
  cd backend
  python -m venv .venv
  # On Windows:
  .venv\Scripts\activate
  # On Linux/macOS:
  source .venv/bin/activate

  pip install -r requirements.txt
  ```
- Start the API server:
  ```bash
  uvicorn app.main:app --reload
  ```
  The API will start at [http://localhost:8000](http://localhost:8000) using a local SQLite database by default.

  Note: the **Maigret** tool runs via Docker (`soxoj/maigret:latest`), so Docker must be running even in local dev mode for that tool to work.

#### 2. Frontend Setup
- Navigate to the `frontend/` directory.
- Install [Node.js](https://nodejs.org/) (v18+) if not already installed.
- Install dependencies and start the dev server:
  ```bash
  cd frontend
  npm install
  npm run dev
  ```
  The frontend will start at [http://localhost:5173](http://localhost:5173) and automatically proxies `/api` requests to the local backend.

---

## 📂 Project Directory Structure

```
Nexus/
├── docker-compose.yml        # backend + frontend + ollama
├── .env.example               # Template environment file
├── .gitignore
├── README.md                  # This file
│
├── backend/                   # FastAPI Application
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py            # API entry point
│       ├── config.py          # App configuration
│       ├── api/                # investigations, graph, audit, tools, playbooks, websocket
│       ├── core/               # orchestrator, playbooks engine, relevance engine, docker manager
│       ├── db/                 # Database engine & session
│       ├── models/             # SQLAlchemy DB & Pydantic models
│       └── tools/              # base, registry, maigret, dorker, pii_extractor, permutator
│
└── frontend/                  # React SPA (Vite)
    ├── Dockerfile
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── main.jsx            # Entrypoint
        ├── App.jsx             # Routing
        ├── index.css           # Premium Dark Theme styling & animations
        ├── stores/             # State management (Zustand)
        ├── utils/              # API helpers & Graph mathematics
        └── components/         # Dashboard, Workspace, Canvas Graph, Playbooks modal
```

---

## ✨ Features

1. **Dashboard:** Manage multiple person investigations with search, tag filters, and stats.
2. **Interactive Workspace:** 3-column layout with tool launching, graph metrics, and a node inspector panel.
3. **Canvas-Based Knowledge Graph:** HTML5 Canvas with node dragging, panning, zooming, and Bezier-curve relationship edges.
4. **Playbook Engine:** One-click `person_recon_base` scenario chaining Dorker → PII Extractor → Maigret → PII Extractor.
5. **False-positive filtering:** async, per-platform existence validation (real 404s plus platform-specific checks for sites that fake a "real" response) and an AI relevance scorer (Ollama) before findings are added to the graph.
6. **WebSocket Syncing:** Real-time updates pushed to the graph as the playbook runs.
7. **Audit Trail:** Every node/edge/tool event is logged for traceability.
8. **Mock Fallback System:** Functional mock mode in the frontend when the API is offline.
