# TasteMate

TasteMate is a restaurant SaaS project. The repository currently contains
planning documents, workspace configuration, and scaffolds for Next.js, NestJS,
FastAPI, and a Python SQS worker.

## Local setup

1. Clone the repository and open its root directory.
2. Use Node.js 22 (22.13 or later within the 22.x series) and Python 3.12.
   The `.node-version` and `.python-version` files specify the release lines.
3. Run the checks below. Corepack reads the pnpm version pinned in
   `package.json` and downloads it on first use.

   ```sh
   node --version
   python3 --version
   corepack pnpm --version
   corepack pnpm list --recursive --depth -1
   ```

   If your Node installation omits Corepack, install it with
   `npm install --global corepack` and rerun the checks.

Install workspace dependencies and start the API. Docker with the Compose
plugin is required for the local dependency stack. Copy the root
`.env.example` to `.env` if you want to override the Compose defaults.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev:deps
corepack pnpm --filter @tastemate/api dev
```

Start FastAPI in a second terminal:

```sh
uv sync --project services/ai --locked
uv run --project services/ai --locked uvicorn app:app --app-dir services/ai --port 3002
```

Start the web app in another terminal:

```sh
corepack pnpm --filter @tastemate/web dev
```

Start the worker in another terminal after LocalStack is healthy:

```sh
uv run --project apps/worker --locked python apps/worker/worker.py
```

Once the services are running, run the health checks from a separate terminal:

```sh
corepack pnpm smoke
```

The smoke command checks the web app, both APIs, the worker, PostgreSQL,
Redis, and LocalStack (S3 and SQS). It uses `WEB_PORT` for Next.js, `PORT` for NestJS,
`AI_PORT` for FastAPI, and `WORKER_PORT` for the worker if you use custom ports.
Next.js reads its own port from `PORT` in the terminal that starts it. Compose reads the root `.env` for dependency settings. Keep
local `.env` files out of Git and use placeholders in `.env.example`.

To stop the stack and keep PostgreSQL data:

```sh
docker compose --project-directory . -f infra/docker-compose.yml down
```

See [Commands](AGENTS.md#9-commands) for build and verification commands.

## Secrets and Git hooks

Only `.env.example` files with dummy values are committed. Keep real values
in local, Git-ignored `.env` files or in your environment's secret store.

Install [Gitleaks 8.30.0](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.0)
and put `gitleaks` on your PATH. Enable the repository hook once per checkout:

```sh
git config --local core.hooksPath .githooks
```

The hook checks the Git index for environment files and scans staged changes
for secrets. CI verifies the same environment file rules and scans Git
history. Run the ignore test locally with `sh tests/env-ignore.sh`.

## Feature flags

`voice_enabled` and `text_chat_enabled` are off by default. The API and AI
helpers read `VOICE_ENABLED` and `TEXT_CHAT_ENABLED` from their process
environment. Set the value to `true` to enable a flag. Unknown names are off.

The web app can import `isFeatureEnabled` from
`@tastemate/shared/feature-flags` and pass a config object with the same keys
and boolean values. The helper is safe to call in the browser and evaluates
only the config passed to it. The shared JSON registry must ship with the AI
service at its repository-relative path.

Run the flag tests with `pnpm --filter @tastemate/api test` and
`uv run --project services/ai --locked pytest services/ai`.

## API and streaming contracts

See [the contracts package](packages/contracts/README.md) for generation,
drift checks, and OpenAPI compatibility checks.

## Planning documents

Serve the documents from the repository root:

```sh
python3 -m http.server 3000 --bind 127.0.0.1 --directory docs
```

Open the [product and architecture plan](docs/ai-better-plan.html) or the
[implementation roadmap](docs/ai-better-implementation-roadmap.html) from the
directory listing at `http://127.0.0.1:3000/`.
