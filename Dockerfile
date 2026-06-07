# ─── Frontend build stage ───
FROM node:20-bullseye-slim AS frontend-build
WORKDIR /app/frontend
# Pinned to pnpm v10 — v11 ships breaking changes (Node 22+ required, config
# moved out of package.json into pnpm-workspace.yaml, new security defaults).
RUN npm install -g pnpm@10.33.4

# Copy package.json, lock file, pnpm-workspace.yaml (holds patchedDependencies
# for pnpm v10), and patches/ — all required before --frozen-lockfile install.
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
COPY frontend/patches ./patches

# Cache mount keeps the pnpm store across builds (even across platforms)
RUN --mount=type=cache,target=/root/.local/share/pnpm/store,id=pnpm \
    pnpm install --frozen-lockfile

COPY frontend/ .
RUN pnpm build

# ─── Backend dependencies stage ───
FROM python:3.13-slim AS backend-build
WORKDIR /app/backend

# Cache apt packages across builds
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends build-essential pkg-config git

RUN pip install --no-cache-dir uv

# Copy dependency spec + lock file only
COPY backend/pyproject.toml backend/uv.lock* ./

# Cache the uv/pip cache directory - this is the BIG win for Python
RUN --mount=type=cache,target=/root/.cache/uv,id=uv \
    uv sync --no-dev

# Now copy app code (does NOT re-trigger dependency install)
COPY backend/ .

# ─── Final runtime stage ───
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    apt-get update \
    && apt-get install -y --no-install-recommends curl gnupg supervisor nginx sqlite3 \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs

WORKDIR /app

COPY . .
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/supervisor.conf /etc/supervisor/conf.d/supervisor.conf

RUN chmod +x ./docker/start.sh

COPY --from=frontend-build /app/frontend/.next frontend/.next
COPY --from=frontend-build /app/frontend/node_modules frontend/node_modules

COPY --from=backend-build /app/backend/.venv /app/backend/.venv
COPY --from=backend-build /app/backend /app/backend

ENV PATH="/app/backend/.venv/bin:$PATH"

RUN cd /app/backend && python scripts/sync_state_and_triggers.py

# Each container gets its own copy of /app/backend/data, seeded from the image.
# Set RL_ENV_DATABASE_SEED to an in-container path to launch against a
# different DB; see README "Launching with a different DB".
VOLUME ["/app/backend/data"]

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -fsS http://localhost/api/health || exit 1

CMD ["./docker/start.sh"]
