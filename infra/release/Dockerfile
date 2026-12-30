FROM node:22.24.0-bookworm-slim AS node-deps
WORKDIR /app
RUN --mount=type=secret,id=build_ca \
    export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; \
    if [ ! -f "$NODE_EXTRA_CA_CERTS" ]; then unset NODE_EXTRA_CA_CERTS; fi; \
    npm install --global pnpm@11.25.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN --mount=type=secret,id=build_ca \
    export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; \
    if [ ! -f "$NODE_EXTRA_CA_CERTS" ]; then unset NODE_EXTRA_CA_CERTS; fi; \
    pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
FROM node-deps AS node-web
RUN NEXT_TELEMETRY_DISABLED=1 TASTEMATE_STANDALONE=true pnpm --filter @tastemate/web build

FROM node-deps AS node-api
RUN pnpm --filter @tastemate/api build
RUN --mount=type=secret,id=build_ca \
    export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; \
    if [ ! -f "$NODE_EXTRA_CA_CERTS" ]; then unset NODE_EXTRA_CA_CERTS; fi; \
    pnpm --filter @tastemate/api --prod deploy --legacy /out/api

FROM node:22.24.0-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=node-web --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=node-web --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=node-web --chown=node:node /app/apps/web/public ./apps/web/public
USER node
CMD ["node", "apps/web/server.js"]

FROM node:22.24.0-bookworm-slim AS api
WORKDIR /app
ENV NODE_ENV=production
ADD --checksum=sha256:ca4a9dc14e06c3f84274eff3ffed0e5d4d3463141593e1159eb4a0904df6cd74 https://truststore.pki.rds.amazonaws.com/ap-south-1/ap-south-1-bundle.pem /tmp/tastemate-rds.pem
RUN install -D -m 0644 /tmp/tastemate-rds.pem /etc/ssl/certs/tastemate-rds.pem && rm /tmp/tastemate-rds.pem
COPY --from=node-api --chown=node:node /out/api/node_modules ./node_modules
COPY --from=node-api --chown=node:node /app/apps/api/dist ./dist
COPY --from=node-api --chown=node:node /app/apps/api/scripts ./scripts
COPY --from=node-api --chown=node:node /app/apps/api/migrations ./migrations
USER node
CMD ["node", "dist/main.js"]

FROM ghcr.io/astral-sh/uv:0.13.9 AS uv-bin
FROM python:3.12.12-slim-bookworm AS python-base
ENV PYTHONUNBUFFERED=1 UV_PYTHON_DOWNLOADS=never
COPY --from=uv-bin /uv /usr/local/bin/uv
WORKDIR /app
RUN useradd --system --uid 10001 tastemate

FROM python-base AS ai
WORKDIR /app/services/ai
RUN install -d -m 0755 /app/packages /app/packages/shared
COPY --chmod=0644 packages/shared/feature-flags.json packages/shared/ingredients.json /app/packages/shared/
COPY services/ai/pyproject.toml services/ai/uv.lock ./
RUN --mount=type=secret,id=build_ca \
    export SSL_CERT_FILE=/run/secrets/build_ca; \
    if [ ! -f "$SSL_CERT_FILE" ]; then unset SSL_CERT_FILE; fi; \
    uv sync --locked --no-dev --no-install-project
COPY --chmod=0644 services/ai/app.py services/ai/dish_questions.py services/ai/feature_flags.py \
     services/ai/follow_up.py services/ai/ingredient_vocabulary.py services/ai/live_voice.py services/ai/local_menu.py \
     services/ai/menu_retrieval.py services/ai/menu_voice.py services/ai/negation.py services/ai/no_match.py services/ai/price_limits.py services/ai/similar.py \
     services/ai/phase02_pair.py services/ai/safety.py services/ai/sarvam_voice_smoke.py \
     services/ai/text_telemetry.py services/ai/text_turn.py services/ai/text_turn_models.py \
     services/ai/text_turn_providers.py services/ai/text_turn_route.py services/ai/text_waiter.py \
     services/ai/token_meter.py services/ai/understanding.py services/ai/voice_admission.py services/ai/waiter_audio.py \
     services/ai/waiter_plan.py services/ai/waiter_preferences.py services/ai/waiter_speech.py ./
USER 10001
CMD [".venv/bin/uvicorn", "app:app", "--host", "127.0.0.1", "--port", "3002", "--no-access-log"]

FROM python-base AS worker
ADD --checksum=sha256:ca4a9dc14e06c3f84274eff3ffed0e5d4d3463141593e1159eb4a0904df6cd74 https://truststore.pki.rds.amazonaws.com/ap-south-1/ap-south-1-bundle.pem /tmp/tastemate-rds.pem
RUN install -m 0644 /tmp/tastemate-rds.pem /etc/ssl/certs/tastemate-rds.pem && rm /tmp/tastemate-rds.pem
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-mar && rm -rf /var/lib/apt/lists/*
COPY apps/worker/pyproject.toml apps/worker/uv.lock ./
RUN --mount=type=secret,id=build_ca \
    export SSL_CERT_FILE=/run/secrets/build_ca; \
    if [ ! -f "$SSL_CERT_FILE" ]; then unset SSL_CERT_FILE; fi; \
    uv sync --locked --no-dev --no-install-project
COPY --chmod=0644 apps/worker/worker.py apps/worker/menu_import.py apps/worker/voice_alerts.py ./
USER 10001
CMD [".venv/bin/python", "worker.py"]
