# Phase 09 · Public QR menu and mobile browsing

**Status: Software verified locally**

## Admin workflow

1. Publish an approved menu from **Restaurant admin → Publish menu**.
2. Open **Menu QR code** and choose **Create menu QR code**.
3. Open the displayed link to test it, or select **Print QR card**.
4. Use **Replace QR code** to retire the previous card and generate a new
   link. An unknown or retired code returns a menu-link unavailable page.

Guests visiting the link can browse the current published menu without a
TasteMate account. English, Hindi and Marathi controls localize guest copy.
Approved dish name translations appear with the original name as fallback.
Prices use Indian grouping and Latin digits. Approved photos load lazily.
Videos fetch their poster first and fetch the clip on tap, with byte ranges
available for mobile playback.

## Deployment and freshness

Set `GUEST_MENU_ORIGIN` in the web process to the HTTPS origin guests can
reach. The QR page otherwise uses the current web origin for local tests.
A Codex preview requires the environment owner's Codex session, so a QR
pointing to that preview is suitable for owner testing only.

For the CloudFront deployment, keep dynamic QR pages, React Server Component
responses and media uncached so publication and revocation take effect on the
next request. Forward query strings, including the locale, to the Next.js
origin. Keep fingerprinted `/_next/static/*` assets cacheable. Use the site's
private S3 media bucket through the authorized API rather than exposing the
bucket. CloudFront provisioning and physical-phone tests require a deployed
guest origin.

If the API has a temporary outage, a running web instance can show the last
menu it verified for that QR and language for up to five minutes. A banner
warns guests to check current prices with staff. Stale pages show text while
media access is checked live. The fallback is held in memory per web
instance, so a new or restarted instance needs a successful origin read
before it can offer a fallback. An explicit missing or retired code clears
the stored fallback for that code.


## Local verification

The 13 API and web tests passed, including PostgreSQL checks for QR
issuance, authorization, retired codes, approved-only snapshots and media
revocation. A phone-sized browser decoded the printed QR and browsed the
menu as a signed-out guest. It checked keyboard navigation, Devanagari,
language fallback, Indian price formatting, no video transfer before a tap,
video byte ranges, and the stale menu notice during an API outage.

Four cold Chromium runs at 390 × 844 with 1.6 Mbps downlink and 150 ms
latency measured up to 143,939 compressed JS/CSS bytes and 692 ms p75 LCP.
These are lab measurements. Android and iPhone camera scans, payment-app
browsers, screen readers and CloudFront deployment remain to be verified.
