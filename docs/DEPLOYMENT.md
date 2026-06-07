# Deployment Guide

## Prerequisites

- Docker 24+ with BuildKit enabled
- Optional: `docker buildx` for multi-arch builds (amd64/arm64)

## Build the Image

From the project root:

```bash
docker build -f docker/Dockerfile -t rl_obsidian .
```

## Run the Container

```bash
docker run --rm -p 80:80 --env-file backend/.env rl_obsidian
```

Or with Docker Compose:

```bash
docker compose -f docker/docker-compose.yml up --build
```
Services managed within the container:

- `uvicorn app.main:app` – FastAPI backend on port 8000
- `next start` – Next.js frontend on port 3000
- `nginx` – reverse proxy listening on port 80 proxying to frontend/backend, with generous timeouts for `/api/state`

Supervisor ensures all services restart automatically if they exit.

## Configuration

- Update `docker/nginx.conf` to change routes/timeouts.
- Adjust `docker/supervisor.conf` for different commands or ports.
- Environment variables may be injected via `.env` files copied during build (`backend/.env`, `frontend/.env`).

For production, configure any necessary environment variables (for example `RL_ENV_API_PREFIX`) or update `app.config` before building.
