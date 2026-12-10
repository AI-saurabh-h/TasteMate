# TasteMate

TasteMate is a restaurant SaaS project. The repository currently contains
planning documents, the root workspace configuration, and a NestJS API scaffold.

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

From another terminal, run the health checks:

```sh
corepack pnpm smoke
```

The smoke command checks the API, PostgreSQL, Redis, and LocalStack (S3 and
SQS). If you start the API with a custom `PORT`, use the same value for the
smoke command. Compose reads the root `.env` for dependency settings. Keep
local `.env` files out of Git and use placeholders in `.env.example`.

To stop the stack and keep PostgreSQL data:

```sh
docker compose --project-directory . -f infra/docker-compose.yml down
```

See [Commands](AGENTS.md#9-commands) for build and verification commands.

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
