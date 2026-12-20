# syntax=docker/dockerfile:1
# Subtitle Studio — imagem única (API + interface + worker Python + FFmpeg).
# Build: docker compose build   ·   Execução: docker compose up -d (ver README, seção Docker)

# ---------- 1) Node: compila frontend e backend ----------
FROM node:22-trixie-slim AS node-build
# Ferramentas para compilar o better-sqlite3 caso não haja binário pré-compilado.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci
COPY apps ./apps
RUN npm run build && npm prune --omit=dev

# ---------- 2) Python: ambiente do worker ----------
FROM python:3.14-slim-trixie AS python-build
COPY workers/transcription/requirements.txt /tmp/requirements.txt
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements.txt

# ---------- 3) Execução ----------
FROM python:3.14-slim-trixie AS runtime
# FFmpeg (com libass, para gravar a legenda no vídeo) e fontes usadas pelos estilos do editor.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg fonts-dejavu-core fonts-liberation fonts-roboto-unhinted fonts-inter fonts-montserrat \
    && rm -rf /var/lib/apt/lists/*
# Mesmo Debian (trixie) nas duas imagens: o binário do Node e o módulo nativo do SQLite são compatíveis.
COPY --from=node-build /usr/local/bin/node /usr/local/bin/node
COPY --from=python-build /opt/venv /opt/venv

ARG APP_UID=1000
RUN useradd --create-home --uid ${APP_UID} app
WORKDIR /app
COPY --chown=app:app package.json ./
COPY --from=node-build --chown=app:app /src/node_modules ./node_modules
COPY --from=node-build --chown=app:app /src/apps/backend/package.json ./apps/backend/package.json
COPY --from=node-build --chown=app:app /src/apps/backend/dist ./apps/backend/dist
COPY --from=node-build --chown=app:app /src/apps/frontend/dist ./apps/frontend/dist
COPY --chown=app:app workers/transcription/main.py ./workers/transcription/main.py
COPY --chown=app:app workers/transcription/adapters ./workers/transcription/adapters
COPY --chown=app:app workers/transcription/services ./workers/transcription/services
RUN mkdir -p /app/storage /data/output && chown -R app:app /app/storage /data

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    STORAGE_DIR=/app/storage \
    OUTPUT_DIR=/data/output \
    PYTHON_BIN=/opt/venv/bin/python \
    WORKER_DIR=/app/workers/transcription \
    HF_HOME=/app/storage/models/.hf-cache
USER app
EXPOSE 3000
VOLUME ["/app/storage", "/data/output"]
# HOST=0.0.0.0 dentro do contêiner: o servidor se recusa a iniciar sem APP_PASSWORD.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/backend/dist/index.js"]
