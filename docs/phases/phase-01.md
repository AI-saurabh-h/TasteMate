# Phase 01 · Repository, contracts and CI

**Status: Closed** (10 December 2026)

This is the project status recorded on request. Local and hosted verification are recorded below. The roadmap exit gate remains open while required PR checks are unenforced on `dev`. [Phase 01 roadmap](../ai-better-implementation-roadmap.html#phase-01)

## PRs, commits and reviewer

| Item | Record |
| --- | --- |
| Remote baseline | `dev` includes the Phase 01 workspace commit `ae679f21adcd4f29be46e40122a6457232ad5553` and the subsequent merge `4e4efe8a2acb56dc8ab69d415a0fa6dd123a7910`. |
| Contracts commit | `e57b13e3ff039273bd0adead6c2eea8ea8394afe` contains the foundation scaffold and generated contracts. |
| Workspace completion | `ae679f2` adds feature flags, secret scanning, PR workflows, Next.js web, and the Python SQS worker. |
| Hosted verification PR | [PR #1](https://github.com/AI-saurabh-h/TasteMate/pull/1) merged into `dev` after all three CI jobs passed. It carried the LangGraph design update and verified the Phase 01 baseline through CI. |
| Reviewer | No reviewer or approval is recorded. |

[GitHub pull requests](https://github.com/AI-saurabh-h/TasteMate/pulls?q=is%3Apr)

## Tool decisions

- **pnpm 11.25.0 on Node.js 22** manages the NestJS and Next.js workspace and uses a frozen workspace lockfile in CI. [Root manifest](../../package.json)
- **uv on Python 3.12** manages separate locked environments for FastAPI and the worker. CI pins uv 0.13.9 and caches against both lockfiles. [CI setup](../../.github/actions/setup/action.yml)
- **Python worker** uses boto3 and LocalStack SQS with dummy credentials. It polls the dev queue, acknowledges valid messages, and carries a placeholder `tenant_id` for Phase 03. Phase 01 adds no job-specific business logic. [Worker](../../apps/worker/worker.py)

## Verification

The clean-checkout gate was run on a temporary snapshot of the workspace before the web and worker scaffolds landed locally. The web and worker checks below were run in the workspace after their respective scaffolds were added.

| Local commands | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `uv lock --project services/ai --check`, `uv sync --project services/ai --frozen` | Passed in the clean snapshot. The later web frozen install and worker frozen uv sync also passed. |
| `pnpm --recursive run lint`, `pnpm --recursive run typecheck`, `pnpm --recursive run test`, `pnpm --recursive run build` | Clean snapshot passed the NestJS checks, including 4 Jest tests. The later web lint, typecheck, health-route test, and production build passed. |
| `uv run --project services/ai --locked pytest services/ai` and the CI Ruff, mypy, and Python compile checks | Passed for the AI service, including 3 pytest tests. |
| `uv run --project apps/worker --locked pytest apps/worker` and the worker Ruff, mypy, and Python compile checks | Passed. One live LocalStack test verified receipt, tenant ID preservation, and deletion of a dummy message. |
| `pnpm contracts:check`, `pnpm contracts:breaking HEAD` | Passed against the clean snapshot. Regeneration left no diff. The unchanged OpenAPI specs passed comparison. |
| `sh tests/env-ignore.sh`, `gitleaks git --redact --no-banner`, `actionlint` | Passed locally. Gitleaks reported no leaks in the verified snapshot. |
| `pnpm dev:deps`, `bash infra/ci-smoke.sh` | The latest local run of `pnpm smoke` passed for Next.js, NestJS, FastAPI, the worker, PostgreSQL, Redis, and LocalStack without production credentials. |

**GitHub CI:** All hosted PR jobs passed for PR #1: lint, test, build and contracts, smoke, and Gitleaks. Secret scanning also passed on the push of the merge commit to `dev`. [PR CI run](https://github.com/AI-saurabh-h/TasteMate/actions/runs/48515410908) · [Push scan](https://github.com/AI-saurabh-h/TasteMate/actions/runs/48515941741)

### Negative PR evidence

| Scenario | Local result | GitHub PR link |
| --- | --- | --- |
| Breaking OpenAPI change | Removing FastAPI `GET /health` caused `pnpm contracts:check` to fail. After the regenerated spec was committed in the temporary checkout, `pnpm contracts:breaking <baseline>` still failed with `api-path-removed-without-deprecation`. | Pending. GitHub returned no matching PR. |
| Staged environment file or secret | A force-added `.env` failed `sh tests/env-ignore.sh`. A separate synthetic staged secret was rejected by the Gitleaks pre-commit hook. | Pending. GitHub returned no matching PR. |

## Branch protection

GitHub reports `dev` as unprotected, with zero required checks and no active rules. GitHub returned HTTP 403 when the current integration attempted to create a ruleset requiring pull requests and the three observed CI checks. A repository administrator with settings access can enable the ruleset. [Branch metadata](https://api.github.com/repos/AI-saurabh-h/TasteMate/branches/dev) · [Repository rules settings](https://github.com/AI-saurabh-h/TasteMate/settings/rules)

## Release flags

| Flag | Baseline |
| --- | --- |
| `voice_enabled` (`VOICE_ENABLED`) | OFF |
| `text_chat_enabled` (`TEXT_CHAT_ENABLED`) | OFF |

Unset and unknown flags evaluate to false. This records the repository baseline and local tests. No deployed flag state was checked. [Flag registry](../../packages/shared/feature-flags.json)

## What Phase 02 relies on

- The contracts package provides versioned chat and voice events, OpenAPI specs, generated TypeScript types, and drift and compatibility checks for the voice feasibility harness. [Contracts](../../packages/contracts/README.md)
- PR CI provides locked installs and automated checks for changes to the harness or contracts. Hosted execution passed on PR #1. Required-check enforcement is still pending. [CI workflow](../../.github/workflows/ci.yml)
- The smoke script starts the local services and checks their health against Docker Compose dependencies, giving the harness a reproducible local baseline. The voice flag stays OFF until the Phase 02 decision. [Smoke startup](../../infra/ci-smoke.sh) · [Phase 02 roadmap](../ai-better-implementation-roadmap.html#phase-02)
