# TasteMate contracts

Run these commands from the repository root with Node 22, pnpm as pinned in
`package.json`, Python 3.12, and uv:

```sh
pnpm install --frozen-lockfile
pnpm contracts:generate
pnpm contracts:check
```

Generation builds the NestJS API and exports its Swagger document without
starting a listener. It also exports `app.openapi()` from the FastAPI app
using the locked Python environment in `services/ai`. Edit routes or the
versioned JSON Schema under `schema/`, then regenerate and commit everything
under `generated/`. The check regenerates and compares those files to HEAD,
including any new untracked files.

`@tastemate/contracts` exports `ApiPaths`, `AiPaths`, and `StreamEvent` for
type-only imports. Stream events carry a version, turn ID, and zero-based
sequence within the turn. The schema describes server-to-client payloads.
Audio bytes travel on the media transport.

## OpenAPI compatibility

Install [oasdiff v1.42.0](https://github.com/oasdiff/oasdiff/releases/tag/v1.42.0)
and put `oasdiff` on PATH. After fetching `main`, run:

```sh
pnpm contracts:check
pnpm contracts:breaking
```

The breaking-change command checks both OpenAPI specs against `origin/main`
or local `main`. PR CI uses the PR base branch when `origin/main` is absent. To check against another existing ref, run
`pnpm contracts:breaking <ref>`. A missing ref is an error. If a valid
baseline predates a spec, the command reports that the spec has no baseline
yet. OpenAPI breaking changes at warning level or higher fail the command.
