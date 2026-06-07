# API Overview

## Base URL

Backend routes are served under `http://localhost:8000/api` in development (configurable via `RL_ENV_API_PREFIX`).

## Health

- `GET /health` – returns `{ "status": "ok" }`.

## State Snapshot

### `GET /api/state`

Returns the most recently stored snapshot.

**Response**
```
{
  "snapshot": {
    "snapshot_id": "snapshot-123",
    "ui_state": { ... },
    "data_state": { ... },
    "metadata": { ... },
    "created_at": "2025-01-01T00:00:00Z"
  },
  "message": "ok"
}
```

### `POST /api/state`

Persists the provided snapshot payload.

**Request**
```
{
  "snapshot": {
    "snapshot_id": "snapshot-123",
    "ui_state": {},
    "data_state": {},
    "metadata": {},
    "created_at": "2025-01-01T00:00:00Z"
  }
}
```

**Response**
```
{
  "snapshot": { ... },
  "message": "snapshot saved"
}
```

The schema is generated from `backend/app/schemas/state.py` via `backend/scripts/generate_state_schema.py`.
