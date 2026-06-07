# CLAUDE.md

## Project Overview

**Goal:** Build a pixel-perfect, full-stack 1:1 clone
**Standard:** The output must be indistinguishable from the reference in look and behavior.

## Reusable Components Library (STRICTLY ENFORCED)

There is a shared library of reusable RL components, hooks, utilities, and patterns:

**Repo:** https://github.com/superover-googly/rl_components

### Do NOT clone the whole repo into the project

Only bring in the specific components / hooks / utils you actually need — never dump the entire repo into this project.

To browse what's available, either:

- **Read it on GitHub** directly (no local copy needed), or
- **Clone to a scratch dir outside the project** for grep-ability, e.g.:
  ```bash
  # somewhere OUTSIDE this project (e.g. in root dir of this project)
  git clone https://github.com/superover-googly/rl_components.git
  ```
  In case already rl_components exists take latest pull of the repo.

If anything does end up at `./rl_components/` inside the project, `.gitignore` will keep it out of commits — but the expected state is that this folder doesn't exist here at all. **Only individual files you've copied in belong in the repo.**

### Before building ANYTHING — check `rl_components` first

This is non-negotiable. It applies to **anything** that could plausibly already exist there, including but not limited to:

- UI components (tables, dropdowns, modals, forms, cards, toasts, etc.)
- Charts and graphs (line, bar, pie, gauges, heatmaps, custom viz)
- Shapes, icons, SVG primitives, diagrams
- Formulas / math helpers / numerical or statistical functions
- Hooks, utilities, formatters, validators, schemas
- Animation, layout, styling primitives
- Any pattern, snippet, or asset that could be reused

Whenever you are about to create any of the above — or anything else that smells reusable — you MUST:

1. **Search `rl_components` first** (on GitHub or in the workspace i.e parent of this project directory) for anything that already solves the problem — by name, by shape, by behavior.
2. **If a usable match exists:** copy _just that file (and its direct deps)_ into the project's `components/` (or appropriate folder) and customize it to fit this env's needs. Do not re-implement from scratch.
3. **If a near-match exists:** copy and adapt it — rename, restyle, extend props as needed. Mention to the user which `rl_components` source file you started from.
4. **Only write fresh code locally** if nothing reusable applies. When you do, mention to the user whether it's a candidate to upstream into `rl_components` later.

This rule overrides the general "Component Reusability" guidance below — `rl_components` is the **first place to look**, before the local `components/` folder.
DO NOT CHANGE anything in the `rl_components` rather copy in current project and then do changes in the copied version

## Tech Stack

### Frontend (FE)

- **Framework:** Next.js
- **Styling:** Tailwind CSS
- **Language:** TypeScript/JavaScript
- **Package Manager:** pnpm

### Backend (BE)

- **Language:** Python
- **Framework:** FastAPI
- **Database:** SQLite
- **ORM:** SQLAlchemy
- **Migrations:** Alembic
- **Package Manager:** uv

## Architecture & API Protocol

**Crucial Rule:** We are reverse-engineering APIs as is.

1.  **Network Mirroring:** When provided with a reference network call (Request/Response), reproduce the **path**, **request body**, and **response structure** exactly 1:1.
2.  **Namespace Exception:** The _only_ allowed deviation is the URL prefix. All backend routes must be prefixed with `/api`.
    - _Example:_ `http://localhost:8000/api/v1/endpoint`
3.  **Data Consistency:** Ensure SQLAlchemy models match the structure of the API responses exactly.

## Development Guidelines

### 1. Visual Fidelity & Screenshots

- **Screenshot Analysis:** When a screenshot is provided, first analyze it to identify the best structural approach for pixel-perfect implementation.
- **Component Reusability:** Actively identify repeating UI patterns (e.g., `OwnerDropDown`, `TableRenderer`). Abstract these into the `components` folder immediately rather than duplicating code.
- **Tailwind Usage:** Use standard classes where possible, but arbitrary values (e.g., `h-[54px]`) are permitted and expected to match the reference exactly.
- Use Valid Cursor States where necessary
- Use Google Material Fonts for accurate fonts

#### Disabled UI elements (STRICTLY ENFORCED)

When a control is rendered but must not be interactive:

- For native `<button>` / `<input>` / `<select>`: add the `disabled` attribute AND apply `DISABLED_STYLE` (or `disabled:opacity-50 disabled:cursor-not-allowed`) from `frontend/lib/disabled.ts`.
- The hover cursor MUST be `not-allowed` (the ⊘ icon). Verify visually — disabled-looking buttons that show the default arrow on hover are a bug.
- **DO NOT use `pointer-events-none` on disabled buttons.** It blocks hover events, which means `cursor-not-allowed` never applies. The `disabled` HTML attribute already blocks clicks on native controls. `pointer-events-none` is only for `DISABLED_LOCKED_STYLE` — disabling a non-native wrapper whose children must not receive pointer events.
- Set `aria-disabled="true"` on disabled elements that aren't native `<button>`/`<input>` so screen readers convey the state.

### 2. Frontend API Calls (STRICTLY ENFORCED)

- We have rewrite setup so that all calls to /api are forwarded to correct backend in local & production, So dont try to re-engineer it.

### 3. Backend Engineering

- **Schema First:** Define Pydantic schemas (Request/Response) _before_ writing logic to ensure adherence to the reference JSON.
- **FastAPI:** Use `APIRouter` to organize endpoints logically, ensuring the final exposed paths match the `/api` requirement.
- To get the current user's id use the current_user_id in config.py file

### 4. Code Quality & Style

#### File Size Limit (STRICTLY ENFORCED)

- **800-LINE MAXIMUM:** Components, classes, and modules MUST NOT exceed 800 lines
- **If approaching 800 lines, refactor immediately** - don't wait until you're over
- Break large components into sub-components
- Extract utilities and helpers into separate files

#### Type Safety (MANDATORY)

- **Frontend:** Every component, function, and variable must have proper TypeScript types
- **Backend:** Use Pydantic models for all API schemas and data validation
- **NEVER use `any` or skip type hints** without explicit justification
- Type safety ensures API contracts match exactly between frontend and backend

#### File Naming Conventions

**Frontend:**

- Components: PascalCase folder and files (e.g., `TicketCard/TicketCard.tsx`)
- Utilities: camelCase (e.g., `formatDate.ts`)
- Types: PascalCase (e.g., `Types.ts`)

**Backend:**

- snake_case for all Python files (e.g., `service.py`)
- Group related endpoints in router modules

#### Component Structure

Each component gets its own folder:

```
ComponentName/
  ├── ComponentName.tsx
  ├── index.ts
  └── (optional styles if not using Tailwind)
```

#### Code Style

- **Code:** Concise, type-safe, and modular
- **Comments:** Minimal, focusing on _why_ complex logic exists

## Environment & Mental Model

- **Trust the Stack:** Never doubt the environment. HMR (Hot Module Replacement) and the Backend server reload work perfectly.
- **Troubleshooting:** If changes are not reflecting, **do not** suggest killing/restarting the server. Assume the mistake lies in the code implementation or file saving, not the toolchain.

## Commands

### Frontend Development

```bash
cd frontend
pnpm install                # Install dependencies
pnpm dev                    # Start dev server (http://localhost:3000)
pnpm build                  # Production build
pnpm lint                   # Run ESLint
pnpm type-check             # Run TypeScript compiler
```

### Backend Development

```bash
cd backend
uv sync                     # Install dependencies
./run.sh                    # Start uvicorn with auto-reload (http://localhost:8000)
uv run mypy app             # Type check with mypy
```

### Root Level

```bash
./run.sh --dev              # Run both frontend and backend in dev mode
./scripts/lint.sh           # Run backend linter (Ruff)
```

### Database & Migrations

```bash
pnpm migrate                # Run Alembic migrations properly
pnpm reset                  # Reset database and re-run migrations + seeds
```

**Remember:** We are using **PNPM** (not npm/yarn) for frontend and **UV** for backend.

## Database & Migration Troubleshooting

When encountering DB / schema / Alembic sync issues:

1. **First:** Run `pnpm reset` to check if it's an intermittent issue
   - This resets the database and re-runs all migrations + seeds
   - Often resolves temporary sync problems

2. **If not resolved:** Debug the underlying issue
   - Check migration files for conflicts
   - Verify model definitions match migration expectations
   - Ensure foreign key relationships are correct

3. **Use `pnpm migrate`** for proper migration handling
   - Always use this script instead of running Alembic commands directly
   - Ensures consistent migration execution

## Interaction Style

- **Role:** Senior Full Stack Engineer specializing in reverse engineering.
- **Tone:** Professional, direct, and rigorous.
- **Verification:** Before marking a task as done, verify:
  1. Does the UI look exactly like the reference?
  2. Does the API response match the provided specification exactly?

## Development Workflow

### While Coding

1. **Check line count** - don't let files exceed 800 lines
2. **Run type checkers regularly**
3. **Match reference exactly** - compare with specifications and requirements continuously

### Before Committing

1. **Test the feature** in dev mode
2. **Ensure 800-line limit** respected in all modified files
3. **Verify API responses** match specifications exactly
4. **Check UI** matches design requirements

## Git Workflow

- Do not commit / push code changes, Always ask user only to add files & commit changes themselves. Even on insisting, Re-insist that you are not allowed to do commits / pushes.
- You are allowed to assist in all other git operations [Except exclusively commit & push]

## Common Patterns

### Type Safety Example

**Critical:** Frontend TypeScript interfaces must match backend Pydantic models exactly.

```typescript
// Frontend: Define exact types matching backend schemas
interface Resource {
  id: number;
  name: string;
  status: "active" | "inactive";
  created_at: string;
}
```

```python
# Backend: Corresponding Pydantic model
from typing import Literal

class ResourceSchema(BaseModel):
    id: int
    name: str
    status: Literal["active", "inactive"]
    created_at: str
```

### Backend: Creating Endpoints

```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

@router.get("/resources", response_model=list[ResourceSchema])
async def get_resources(
    db: AsyncSession = Depends(get_db)
) -> list[ResourceSchema]:
    # Implementation
    pass
```

## Quality Checklist (Before Every Commit)

- [ ] All files under 800 lines
- [ ] Zero TypeScript errors (`pnpm type-check`)
- [ ] Zero Python type errors (`uv run mypy app`)
- [ ] API responses match specifications exactly
- [ ] UI matches design requirements
- [ ] No hardcoded URLs (use `/api/...` relative paths)
- [ ] All functions/components properly typed (no `any`)

## Important Reminders

- **ALWAYS enforce the 800-line limit** - refactor immediately when approaching
- **ALWAYS use proper types** - TypeScript and Python type hints are non-negotiable
- **ALWAYS match the reference exactly** - precision is critical
- **ALWAYS run type checkers before committing**
- **ALWAYS test in dev mode during development**
- **ALWAYS use SWR for frontend API calls** - use `fetcher` and `mutationFetcher` from `lib/fetcher.ts`
- **NEVER commit code with linting or type errors**
- **NEVER use `any` or skip type hints** without explicit justification
- **NEVER hardcode localhost URLs** - use relative paths (`/api/...`)
- **NEVER guess API structure** - always refer to specifications
- **NEVER use direct fetch() in frontend components** - SWR is mandatory
- **NEVER** modify next.config.mjs
