# TasteMate SaaS rollout

TasteMate will host one tenant per restaurant. Each restaurant has one outlet and one manager login. Diners use the restaurant’s QR without signing in. TasteMate operators use a separate platform account to onboard restaurants, manage subscriptions, and check usage.

PostgreSQL will hold the platform registry and a schema per restaurant. Identity and QR routing resolve the tenant before access to restaurant data. Menu drafts, published menus, availability, media metadata, and other restaurant records belong in the restaurant schema. Redis sessions, object keys, and worker jobs need the same verified tenant scope. The platform keeps subscription and usage records for billing.

TasteMate holds provider keys on the server. The gateway will reserve each request’s maximum token cost against the restaurant allowance before calling an AI provider, settle actual usage once, and release the unused amount. Voice usage will also record speech time. If a restaurant exhausts its allowance, diners can continue browsing the published menu.

| Phase | Deliverable | Pass before advancing |
| --- | --- | --- |
| 1 · Tenant foundation | Platform schema registry, private PostgreSQL schemas, and operator onboarding for multiple restaurants with one manager each. | Two restaurants sign in to different scopes. Runtime access to the registry and new schemas is denied. Duplicate onboarding rolls back. Existing restaurants acquire a schema. |
| 2 · Restaurant data migration | Move menu, inventory, media, imports, reports, and other restaurant-owned data in tested batches. Give restaurant database roles access only to their own schemas. | Two tenants can publish and browse their own menus. Existing menu versions and QR codes survive migration. Cross-tenant access fails in NestJS, worker jobs, and PostgreSQL. |
| 3 · Platform admin | Add operator sign-in, an audited restaurant and subscription console, and visible subscription status for managers. | Operators can onboard, change plans, and suspend AI service. Managers can see only their own restaurant’s information. |
| 4 · AI metering | Enforce token reservations and reconcile provider usage for text and voice with shared server-side credentials. | Concurrent requests stay within the tenant allowance, retries settle once, and exhausted restaurants retain menu browsing. |
| 5 · Plans and payments | Set plans for different restaurant sizes. Add purchases, upgrades, renewals, top-ups, and invoice reconciliation using the chosen payment integration. | Verified payment events apply a purchase once to the correct restaurant. Failed payments and expired plans follow the agreed policy. |
| 6 · Pilot and rollout | Rehearse migration, recovery, support, and billing for two restaurants with independent menus and usage. | The owner approves the restaurant, guest, and operator flows against a recorded pilot checklist. |

## Phase 1 onboarding

Use the existing operator command after building and applying the PostgreSQL migrations. Supply the manager password through stdin as before. Run the command with a distinct manager login and restaurant name for each new restaurant. An existing outlet without a manager can be attached with `LOGIN --outlet-id UUID`. [Provisioning commands](phases/phase-03.md#provision-a-local-account)

Migration `0015_saas_tenant_schemas.sql` registers existing tenant IDs and creates their private schemas. The onboarding transaction creates the identity, outlet, manager grant and account, and schema together. Schema names come from tenant UUIDs.

Phase 1 prepared the schemas for the data move. Operator onboarding uses the migration connection and the existing command-line workflow.

The API build, lint, typecheck, and all 54 API tests passed locally with PostgreSQL 16 and Redis 7. The 14 isolation tests covered provisioning two restaurants, resolving their manager sessions, denying runtime access to their new schemas, and rolling back a duplicate login. A separate upgrade test reran the migration command and verified that an existing restaurant gained a private schema under a non-superuser database owner.

## Phase 2 restaurant data migration

Migrations `0016` and `0017` move the restaurant data and activate tenant-aware QR routing in one transaction. The original table names are PostgreSQL partition parents. Rows for drafts, publications and their outbox, inventory, media metadata, menu imports, POS sales, guest activity, alerts, and restaurant voice settings now reside in the matching `restaurant_…` schema. Newly provisioned restaurants receive the same tables.

The API keeps row-level security on the parent tables. Workers still use job IDs checked against the tenant before they can claim or update an import. Each restaurant gets a read-only PostgreSQL role with access to its own schema. The service roles use the scoped parent tables and authorized functions. Identity, QR and worker routing, subscription records, and billing usage stay in the shared schemas. Guest sessions and media objects continue to use tenant-scoped Redis and object storage.

A guest QR resolves the exact restaurant before reading its menu, availability or media. The manager preview uses its own authenticated route. The unscoped public menu endpoint is available only for a single-restaurant installation.

### Deployment and recovery

1. Rehearse the migration on a recent private restore. Time it and verify the existing QR codes, menu versions, manager scopes, availability, and queued imports. The migration locks and copies the 14 restaurant tables.
2. Pause API and worker traffic for the cutover. Take a database backup, then use the dedicated migration connection to run `pnpm --filter @tastemate/api db:migrate`. Roll out the matching API and web builds before reopening traffic.
3. Check a QR and manager preview for each restaurant. Verify that queued jobs resume against the right tenant and that another restaurant’s schema is inaccessible. If the migration fails, PostgreSQL rolls the transaction back. If checks fail after commit, keep writes paused while restoring the pre-upgrade database and app release. Restore or recreate the tenant reader roles with their original names before replaying ownership and permissions from a logical backup.

### Verified locally

The upgrade rehearsal used an existing PostgreSQL 16 database with a non-superuser migration owner. Row counts and checksums matched before and after for all 14 moved tables and the QR registry. The original QR still returned the current version, approved media, and live stock. Running the migration command again made no changes. A logical restore into a separate database preserved the menu and its schema permissions.

The integration suite published independent menus for two restaurants, each at version 1. It checked the manager previews, QR menus, media lookup, inventory changes to the same dish ID, and denied database access to the other schema. Database integration tests covered worker job authorization for the claimed tenant.

The API and web builds, lint, and typechecks passed. All 54 API, five web, and five worker tests passed. Regenerated contracts matched on a second run, and the compatibility check passed against the checked-out commit. Mobile Chromium rendered the migrated published menu through both its original QR and the signed-in manager preview.

## Phase 3 platform admin

The TasteMate operator signs in at `/platform/login`. The console onboards a restaurant with one manager and a dedicated PostgreSQL schema, creates named plans, assigns or changes a plan, and pauses or resumes AI for an individual restaurant. Every change records the operator, action and timestamp. Subscription updates also record the previous and new plan and AI access. The console displays the most recent 30 changes.

Restaurant managers continue to use `/admin/login`. Their billing page shows their own assigned plan, AI access, pilot billing status and voice usage. An operator pause makes the public QR menu browse-only and blocks AI admission for that restaurant. Resuming restores access subject to the existing billing, availability and feature settings. Phase 3 introduced operator-managed plan names and assignments. Phase 4 adds AI token allowances, and Phase 5 adds purchases and renewals.

### First operator setup

Apply the database migrations and build the API. As the migration database owner, create a dedicated database login for the console and use `\password` to set its database password interactively.

```sql
CREATE ROLE tastemate_platform_api LOGIN NOBYPASSRLS IN ROLE tastemate_platform_runtime;
\password tastemate_platform_api
```

Configure `DATABASE_PLATFORM_URL` in the API environment with that login. The AWS configuration accepts an optional Secrets Manager ARN for it. Keep this login separate from the restaurant runtime and the migration owner.

Use the migration connection to create the first operator. The password travels through stdin and uses at least 16 characters.

```sh
read -rs -p 'Choose a platform operator password: ' operator_password
printf '\n'
printf '%s\n' "$operator_password" |
  pnpm --filter @tastemate/api db:create-platform-operator taste-operator
unset operator_password
```

The platform sign-in uses its own session and HTTP-only cookie. Operators and managers use separate routes and credentials. The API authorizes each platform mutation, including transactions that create schemas, and stores only password hashes and session token hashes.

### Verified locally

All 55 API tests and five web tests passed. The API and web builds, lint, typechecks, contract regeneration, OpenAPI compatibility against the checked-out commit, and Terraform validation passed. Tests against PostgreSQL and Redis covered two restaurants, duplicate onboarding rollback, stale subscription edits, audit records, manager isolation, and guest browsing through a pause and resume.

Desktop and mobile Chromium exercised onboarding, plan creation and assignment, the audit trail, manager billing, private voice preview denial after a pause, and sign-out. This flow ran with a non-superuser PostgreSQL migration owner and separate logins for the platform and manager API connections.

## Phase 4 AI metering

Both guest channels draw from one monthly token allowance per restaurant. Operators set an allowance when creating a plan and assign the plan in the platform console. Migration `0019` gives existing plans and restaurants without a plan a default of 100,000 tokens per month. A plan with zero tokens makes the QR menu browse-only. Allowances use calendar months in Asia/Kolkata. A late receipt settles against the month of the reservation.

Before dispatching a Gemini or OpenAI request, the AI service asks NestJS to reserve space for the prompt, framing and bounded output. NestJS verifies the active guest turn and resolves its restaurant and channel. PostgreSQL serializes competing debits to the same monthly balance. After the call, the AI service reports total tokens, and the wallet releases the unused amount. Gemini and OpenAI fallback attempts each have their own reservation. Replaying an identical receipt leaves usage unchanged.

When a provider fails to return usable usage metadata, the full reservation is charged as an estimate. Pending receipts keep their reservations. If a provider reports usage above its reservation, the ledger records the provider total and applies the resulting balance to later calls. The ledger stores counts, provider, channel and opaque turn and session identifiers. Sarvam speech continues to draw from the separate voice-minutes allowance.

At exhaustion, new interactive requests stop and QR browsing stays available. An admitted turn can finish its validated reply. The manager’s billing page shows text and voice tokens, outstanding reservations and estimated charges. Operators see usage against the assigned allowance in the restaurant list.

Apply the migration and roll out the matching API and AI service together. Keep paid providers paused during the service cutover, then verify reservation, settlement and the QR browse-only fallback before re-enabling providers. The existing provider credentials, workload authentication and admission flags remain the configuration for this flow.

Local checks covered a non-superuser database upgrade, simultaneous text and voice reservations, receipt replay, previous-month usage, and restaurant isolation. The Chromium walkthrough exercised a guest text turn through the real services with a mocked model response. It verified the recorded tokens on the manager’s page and continued QR browsing after an operator assigned a zero-token plan. Mocked Sarvam and Gemini verified token accounting during a guest voice turn.

The local suites passed 55 API tests, five web tests and 271 AI tests. Builds, lint, typechecks, repeatable contract generation, and OpenAPI compatibility against the checked-out commit also passed.
