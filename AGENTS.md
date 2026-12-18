# AGENTS.md — TasteMate

Instructions for Codex (and any AI coding agent) working in this repository.
Read this file fully before starting any task.

---

## 1. Project overview

TasteMate is a SaaS product. The product and architecture plan and the phased
implementation roadmap are the source of truth:

- `docs/ai-better-plan.html` — product and architecture plan
- `docs/ai-better-implementation-roadmap.html` — phased implementation roadmap

Before building a feature, check which roadmap phase it belongs to and stay
within that phase's scope. If a request conflicts with the plan, say so in the
task summary instead of silently changing direction.

## 2. Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js (TypeScript, App Router) |
| Backend API | NestJS (TypeScript) |
| AI / ML services | Python (FastAPI) |
| Database | PostgreSQL |
| Background jobs | Python 3.12 worker (SQS) |
| Cloud (later phases) | AWS — Cognito, SMS, S3, SQS |

## 3. Repository layout (target)

```
TasteMate/
├── apps/
│   ├── web/          # Next.js frontend
│   ├── api/          # NestJS backend
│   └── worker/       # background job worker
├── services/
│   └── ai/           # Python AI service
├── packages/
│   └── shared/       # shared types, DTOs, utilities
├── infra/            # docker-compose, IaC (later)
├── docs/             # planning documents
└── AGENTS.md
```

Create folders only when a task needs them. Do not scaffold unused services.

## 4. Core principles

1. **Local development first.** Everything must build, run and test locally
   with Docker containers (PostgreSQL, queues) and mocks. Do not require AWS
   to run or test the app.
2. **Mock paid and external providers.** AI/LLM, SMS, email and payment
   providers must sit behind an interface with a mock implementation used by
   default in development and tests.
3. **Feature flags for real integrations.** Real providers are enabled only
   through explicit environment flags (e.g. `USE_REAL_SMS=true`). Default is off.
4. **No secrets in the repo.** Never commit API keys, passwords, tokens or AWS
   credentials. Use `.env` (gitignored) and keep `.env.example` updated with
   placeholder values for every variable you add.
5. **Small, focused changes.** One task = one feature or fix. Do not refactor
   unrelated code in the same task.

## 5. Coding standards

### TypeScript (Next.js, NestJS)
- `strict` mode on; avoid `any`.
- Use ESLint + Prettier; code must pass lint before finishing.
- NestJS: one module per domain (controller, service, DTOs, entity).
- Validate all request input with DTOs (`class-validator`).
- Shared types go in `packages/shared`, not duplicated across apps.

### Python (AI service, worker)
- Python 3.11+, type hints everywhere.
- FastAPI with Pydantic models for request/response.
- Format with `ruff format`; lint with `ruff check`.
- Dependencies pinned in `requirements.txt` (or `pyproject.toml`).

### Database
- All schema changes via migrations; never edit the database by hand.
- Never modify an already-merged migration; add a new one.
- Use UUID primary keys and `created_at` / `updated_at` timestamps.
- Multi-tenant data must always be scoped by tenant/restaurant ID.

### General
- Clear names over comments; comment only the "why".
- Handle errors explicitly; return consistent API error shapes.
- Log with structured logs; never log secrets or personal data.

## 6. Testing

- Every new feature or bug fix includes tests.
- TypeScript: Jest (unit) + Supertest (API endpoints).
- Python: pytest.
- Tests must use mocks/fixtures, never real paid providers or production data.
- Run the relevant test suite before finishing a task and report the result
  in the summary. If tests cannot run, explain why.

## 7. Git and pull requests

- Base branch: `dev`. Never push directly to `main` or `dev`.
- Branch names: `feature/<short-name>`, `fix/<short-name>`, `docs/<short-name>`.
- Commit messages: Conventional Commits, e.g.
  `feat(api): add menu item endpoint`, `fix(web): correct cart total`.
- Pull request description must include:
  - What changed and why
  - Which roadmap phase it belongs to
  - How it was tested
  - Any new environment variables (also added to `.env.example`)
  - Follow-ups or known limitations

## 8. Working in parallel tasks

Several Codex tasks may run at the same time on this repo.

- Stay inside the area the task names (e.g. only `apps/web` for a frontend task).
- Avoid editing shared files (root config, `packages/shared`, migrations)
  unless the task requires it; if you do, mention it clearly in the PR.
- Do not reformat whole files you did not otherwise change.

## 9. Commands

Run these commands from the repository root with Node.js 22 and the pinned
pnpm version. Use `corepack pnpm` in place of `pnpm` if needed.

```sh
pnpm install --frozen-lockfile
pnpm dev:deps
pnpm --filter @tastemate/api dev
pnpm --filter @tastemate/api build
pnpm --filter @tastemate/api test
pnpm --filter @tastemate/api lint
pnpm --filter @tastemate/api typecheck
pnpm --filter @tastemate/web dev
pnpm --filter @tastemate/web build
pnpm --filter @tastemate/web test
pnpm --filter @tastemate/web lint
pnpm --filter @tastemate/web typecheck
uv sync --project apps/worker --locked
uv run --project apps/worker --locked python apps/worker/worker.py
uv run --project apps/worker --locked pytest apps/worker
pnpm smoke
```

Start the AI API with
`uv run --project services/ai --locked uvicorn app:app --app-dir services/ai --port 3002`.
Run each dev server in its own terminal. The web app defaults to port 3000
and exposes `GET /api/health`. Set `PORT` in the web process environment to
override it. Run `pnpm smoke` after the dependencies, web app, APIs, and
worker start. For custom ports, pass `PORT` (NestJS), `AI_PORT` (FastAPI),
`WEB_PORT` (Next.js), and `WORKER_PORT` to the smoke command.

The worker creates and polls the dev SQS queue, logs `ready` on startup,
and serves `GET /health` on port 3003. See `apps/worker/.env.example` for
defaults. Export `SQS_ENDPOINT_URL` before starting the worker or running
its integration test if LocalStack uses a custom port. Messages carry a
placeholder `tenant_id` for Phase 03.

The API reads `PORT` from the process environment and defaults to 3001. For
example, run `PORT=3100 pnpm --filter @tastemate/api dev` to override it.
The app does not load dotenv files. See `apps/api/.env.example` for the
available setting. Run `curl --fail http://127.0.0.1:3001/health` to check a
local API on the default port.

For the SaaS operator console, apply the API migrations, build the API, and
run `pnpm --filter @tastemate/api db:create-platform-operator LOGIN` with the
password on stdin. Set `DATABASE_PLATFORM_URL` to a separate restricted
PostgreSQL login and open `/platform/login`. [Platform setup](docs/saas-rollout.md#phase-3-platform-admin)

For API and streaming schema changes, install uv and run:

```sh
pnpm contracts:generate
pnpm contracts:check
pnpm contracts:breaking
```

Commit regenerated files before running the drift check. See
`packages/contracts/README.md` for the OpenAPI compatibility baseline and
oasdiff setup.

To serve the planning documents:

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory docs
```

## 10. Do not

- Do not commit secrets, `.env` files or credentials.
- Do not call real AI, SMS, email or payment APIs in tests or by default.
- Do not add a new dependency without stating why in the PR.
- Do not delete or rewrite the planning documents in `docs/` unless asked.
- Do not change the tech stack without being asked.
