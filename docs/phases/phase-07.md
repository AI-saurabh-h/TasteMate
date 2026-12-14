# Phase 07 · Menu import and extraction

**Status: Verified locally**

Sign in as the restaurant admin and choose **Import menu**. Upload a file
under 5 MB and wait for the worker to extract suggestions. Review source
references, confidence and row errors. Select the dishes you want, correct
their names or prices, and choose **Add selected dishes to draft**. The
regular menu editor still has just dish name and price.

- **CSV** uses UTF-8 with `name` and `price` (INR) columns and an optional
  stable `item_id`. A repeated POS ID updates its existing draft dish.
  Duplicate IDs within an import and malformed rows are flagged for review.
- **Digital PDF** reads embedded text from up to ten pages and reports page
  and line references.
- **JPEG or PNG** runs local Tesseract OCR. Photo suggestions are marked low
  confidence. Confirm the parsed prices and names against the original.

The import extracts names and prices. Taste ratings, ingredients and
declarations remain unknown. Processing, replacement and review do not
publish anything. Adding selected rows writes the draft and marks the import
applied in one database transaction. Existing menu approval is cleared
when the draft changes, and the same import can be safely retried.

## Local setup

Install Poppler (`pdfinfo`, `pdftotext`), FFmpeg (`ffprobe`) and Tesseract
where the worker runs. The default OCR language is English. Install Marathi
language data and set `MENU_OCR_LANGUAGES=eng+mar` to process Marathi text.
PDFs without embedded text can be supplied as menu photos.

Apply the database migrations and start LocalStack. Run the worker with
`WORKER_DATABASE_URL` using a PostgreSQL login that inherits
`tastemate_worker`. Point the API and worker at the same
`SQS_ENDPOINT_URL` and `WORKER_QUEUE_NAME`. The worker creates the local
queue on startup. See [API configuration](../../apps/api/.env.example) and
[worker configuration](../../apps/worker/.env.example).

Sources are stored privately in PostgreSQL until extraction finishes or a
replacement supersedes the import. The scoped worker claims a job with an
expiring lease and rechecks the submitting admin’s access before saving
results. Duplicate SQS deliveries share one job result. If queue delivery
fails, the original stays queued and the admin can retry delivery.

## Verification

A phone-sized Chromium test against PostgreSQL and LocalStack verified
duplicate upload deduplication, an expired worker claim followed by retry,
CSV errors and correction, embedded PDF text, low-confidence OCR from a
blurred photo, replacement, and a stable POS ID price update without a
duplicate dish. The draft stayed unchanged until explicitly applying rows.
