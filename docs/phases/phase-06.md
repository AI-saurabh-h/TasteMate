# Phase 06 · Dish photos and short videos

**Status: Verified locally**

In the restaurant admin page, open **Edit dish photos and videos** and expand
a dish. Upload a JPEG, PNG or WebP photo, or an MP4/MOV clip between 5 and
15 seconds. Files must be under 15 MB. Describe the visible food in the
alternative text. After processing, review the result and approve it to
include it in the guest preview for an approved dish. The current menu has
one price per dish and supports one photo and one clip per dish.

The API accepts uploads through an authenticated relay to a private S3 bucket.
It checks the file signature and media dimensions before rendering WebP images
and posters or silent H.264 clips without source metadata. Original files have
no serving route. Replacement creates a fresh asset requiring approval and
revokes the previous ID. After approval, the guest preview loads a poster
and fetches the video only when the guest taps **Play video**.

## Local setup

Install FFmpeg and ffprobe with support for libwebp and libx264. Start the
project dependencies and migrate PostgreSQL. Create a private LocalStack
bucket using the development credentials.

```sh
pnpm dev:deps
pnpm --filter @tastemate/api db:migrate
docker compose --project-directory . -f infra/docker-compose.yml exec \
  -e AWS_ACCESS_KEY_ID=test -e AWS_SECRET_ACCESS_KEY=test \
  -e AWS_DEFAULT_REGION=us-east-1 -e AWS_EC2_METADATA_DISABLED=true \
  localstack awslocal --endpoint-url http://127.0.0.1:4566 \
  s3api create-bucket --bucket tastemate-media
```

Pass the media variables in [the API environment example](../../apps/api/.env.example)
to the API process. Use a bucket with S3 Block Public Access and scoped
service credentials in deployment. If cleanup fails after removal or
replacement, the remaining bytes are private and the old media ID is revoked.
Configure an object-retention policy appropriate to the site before deployment.

Public guest media delivery belongs to the later publication and QR menu
phases. The Phase 06 guest preview requires a restaurant admin session.


## Verification

The 13 API and web tests passed, including PostgreSQL outlet isolation for
draft and approved media. A 390 × 844 Chromium test used PostgreSQL and
LocalStack on a throttled connection. It verified file rejection, an
interrupted upload, upload and approval of both media types, revocation on
replacement or removal, and zero video requests before tapping playback.
A processed MP4 fixture retained its video stream and omitted its source
title metadata.
