# Phase 08 · Approval, localization and versioned publication

**Status: Verified locally for one restaurant**

Open **Restaurant admin → Publish menu**. Use **Review dish facts and
declarations** to approve the current draft when its required fields are
complete. In **Publish menu**, select English, Hindi or Marathi and enter
any translated dish names. Save and approve the translations separately.
The preview and guest API use the approved original name wherever a
translation is missing or awaiting review.

Select **Publish approved menu** to create a new immutable version. The
current version is served by `GET /v1/public/menu`, with an optional
`locale=en|hi|mr` query. Guest QR links and browsing are Phase 09.
Draft edits never update the current menu. To roll back, choose a previous
version in **Publication history**. The restaurant’s current draft stays
available for review, and the restored snapshot becomes a new version.

## Storage and scope

The publication transaction writes the snapshot and an outbox event.
A PostgreSQL projector advances the current-version pointer in the same
transaction. The guest API reads this pointer directly. It holds no Redis
copy that can drift out of sync. Each version records its approved draft
revision and, for restores, the original version. Schema privileges prevent
the runtime login from editing prior snapshots.

Only guest-facing approved facts and media references enter the snapshot.
Media revoked after publication no longer appears in the guest API.
Locale approval is specific to the locale revision and source draft revision.
The public API rejects requests until an eligible version has been published.
Production activation requires confirming the restaurant’s labelling obligations.

## Verification

The PostgreSQL-backed suite and a phone-sized Chromium test verified that
incomplete or stale drafts cannot publish, pending translations fall back to
source, approved Marathi takes effect only after publishing, price edits stay
private and restoring an earlier snapshot creates a new version.
