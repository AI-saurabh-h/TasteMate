# Phase 03 · Outlet admin sign-in and tenant isolation

**Status: Closed under the outlet-admin scope**

The product now uses one provisioned login ID and password per outlet. The
restaurant can let its manager or chef operate that account. Each account
inherits only the permissions of its assigned outlet. [Phase 03 roadmap](../ai-better-implementation-roadmap.html#phase-03)

## How sign-in works

- The database enforces a single account per outlet and a globally unique
  login ID. Passwords are salted and hashed with scrypt.
- The API temporarily locks an account after five consecutive incorrect
  passwords. Successful sign-in creates an eight-hour session. Sign-out
  revokes it, and revoking the account's outlet grant ends access.
- The web sign-in page is at `/admin/login`. It keeps the session token in an
  HTTP-only cookie and resolves the outlet through the API. The client
  cannot choose a different outlet.
- The API uses a restricted PostgreSQL role. Tenant context is local to
  each pooled transaction, and scoped worker retries recheck current grants.
- Outlet sign-in is the only public staff sign-in. The chain master catalogue's
  internal tenant model provides no separate public head-office login.

## Provision a local account

Start the local dependencies and run the migration with the local admin DSN
from [the API environment example](../../apps/api/.env.example). Build the API
before running the provisioner. The password is supplied interactively
through stdin.

```sh
pnpm dev:deps
export DATABASE_MIGRATION_URL=postgresql://tastemate:tastemate_dev@127.0.0.1:5432/tastemate
pnpm --filter @tastemate/api db:migrate
pnpm --filter @tastemate/api build
read -r -s -p 'Choose an admin password: ' outlet_admin_password
printf '\n'
printf '%s\n' "$outlet_admin_password" |
  pnpm --filter @tastemate/api db:create-outlet-admin sample-admin "Sample Restaurant"
unset outlet_admin_password
```

For an existing outlet, pass the login ID followed by `--outlet-id` and its
UUID. Provisioning fails if that outlet or login ID already has an account.
The same command provisions independent restaurants after the SaaS tenant
migration. [SaaS rollout](../saas-rollout.md)

Use a separate PostgreSQL login inheriting `tastemate_runtime` for
`DATABASE_RUNTIME_URL` when starting NestJS. The migration login cannot
serve sign-in. For a local runtime login, open `psql` as the migration
user and run:

```sql
CREATE ROLE tastemate_api LOGIN IN ROLE tastemate_runtime;
\password tastemate_api
```

Set the runtime connection URL with that role and password in the API
process environment. Start the web app with `API_ORIGIN` pointing to NestJS.

## Verify isolation

On a disposable database, set `PHASE03_TEST_DATABASE_URL` to the migration
DSN, build the API, and run `pnpm --filter @tastemate/api test:isolation`. The suite also
covers existing catalogue inheritance and worker authorization behavior.


Seven integration tests passed on PostgreSQL 16. A smoke test of the built
Next.js and NestJS applications verified the password form, the assigned
outlet page, the secure session cookie, and revocation on sign-out. API and
web lint, type checks, and builds passed. The regenerated OpenAPI contract
was compatible with the previous committed contract.
