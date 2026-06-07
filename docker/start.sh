#!/usr/bin/env bash
set -euo pipefail

# Mirrors pydantic Settings.database_path: env override flows through to all
# engines, so start.sh has to read the same var to keep the seed copy and the
# alembic stamp in sync with what the backend will open.
DB_PATH="${RL_ENV_DATABASE_PATH:-/app/backend/data/data.db}"
mkdir -p "$(dirname "${DB_PATH}")"

# Setting RL_ENV_DATABASE_SEED tells the runtime "I'm launching against a
# specific seed DB at this path." It must exist, must be a valid SQLite DB
# with a users table, and must copy successfully — anything else is a hard
# exit so an orchestrator can detect a misconfigured launch instead of
# silently degrading to the image-baked DB.
# Unset/empty = no seeding, use the image-baked DB.
if [ -n "${RL_ENV_DATABASE_SEED:-}" ]; then
    SEED_PATH="${RL_ENV_DATABASE_SEED}"

    if [ ! -f "${SEED_PATH}" ]; then
        echo "RL_ENV_DATABASE_SEED is set to ${SEED_PATH} but the file does not exist; refusing to start" >&2
        exit 1
    fi

    SEED_STATUS=$(/app/backend/.venv/bin/python -c "
import sqlite3
try:
    conn = sqlite3.connect('${SEED_PATH}')
    tables = {r[0] for r in conn.execute(\"SELECT name FROM sqlite_master WHERE type='table'\").fetchall()}
    conn.close()
    print('ok' if 'users' in tables else 'missing_users_table')
except sqlite3.DatabaseError:
    print('not_sqlite')
")
    if [ "${SEED_STATUS}" != "ok" ]; then
        echo "Seed at ${SEED_PATH} is invalid (${SEED_STATUS}); refusing to start" >&2
        exit 1
    fi

    echo "Seeding ${DB_PATH} from ${SEED_PATH}"
    if ! cp "${SEED_PATH}" "${DB_PATH}"; then
        echo "Failed to copy seed from ${SEED_PATH} to ${DB_PATH}; refusing to start" >&2
        exit 1
    fi
    chmod u+w "${DB_PATH}"
else
    echo "RL_ENV_DATABASE_SEED is unset; using image-baked DB at ${DB_PATH}"
fi

# Sync state_schema and dbchangelog triggers (drop existing, update schema, add triggers)
cd /app/backend && /app/backend/.venv/bin/python scripts/sync_state_and_triggers.py || true

# Start Supervisor (which manages uvicorn, next, and MCP)
exec /usr/bin/supervisord -c /etc/supervisor/conf.d/supervisor.conf
