# Deployment Guide — TravelPlan

This document covers local development, Docker Compose, GitHub Actions CI/CD, cloud deployment (Vercel + Render + MongoDB Atlas + Redis + AWS S3), and rollback.

Secrets must never be committed. Use GitHub Secrets, Render env vars, and Vercel project settings.

---

## 1. Local setup (without Docker)

```bash
# Backend
cp env/backend.development.example.env backend/.env
# Edit MONGO_URI, JWT_SECRET, etc.
cd backend && npm ci && npm run dev

# Frontend (new terminal)
cp env/frontend.development.example.env frontend/.env
cd frontend && npm ci && npm run dev
```

Open http://localhost:3000 — Vite proxies `/api` to `:5000`.

Quality commands:

```bash
npm ci                         # root (prettier)
npm run lint                   # backend + frontend
npm test                       # backend node:test + frontend vitest
npm run build                  # frontend production build
npm run format:check           # prettier on infra files
```

---

## 2. Docker setup (one command)

```bash
cp .env.docker.example .env.docker
# Set JWT_SECRET (required) and optional API keys

docker compose --env-file .env.docker up --build
# or: npm run docker:up
```

| Service   | URL / port                         |
|-----------|-------------------------------------|
| Frontend  | http://localhost:3000 (nginx)      |
| Backend   | http://localhost:5000/api/health   |
| MongoDB   | localhost:27017                    |
| Redis     | localhost:6379                     |

Architecture:

```
Browser → frontend (nginx:80)
              ├─ static SPA
              ├─ /api/*      → backend:5000
              └─ /socket.io/* → backend:5000
         backend → mongo, redis, (external S3/AI/Weather)
```

Stop:

```bash
npm run docker:down
# or: docker compose --env-file .env.docker down
```

Data persists in named volumes: `mongo_data`, `redis_data`, `backend_uploads`, `backend_logs`.

---

## 3. Environment management

| Environment | Backend template | Frontend template |
|-------------|------------------|-------------------|
| Development | `env/backend.development.example.env` | `env/frontend.development.example.env` |
| Staging     | `env/backend.staging.example.env` | `env/frontend.staging.example.env` |
| Production  | `env/backend.production.example.env` | `env/frontend.production.example.env` |
| Docker local| `.env.docker.example` | baked via compose build-args |

**Production backends** (Render) use Atlas `MONGO_URI`, managed Redis `REDIS_URL`, and `STORAGE_PROVIDER=s3`.

**Production frontends** (Vercel) must set:

- `VITE_API_URL` → `https://<render-host>/api`
- `VITE_SOCKET_URL` → `https://<render-host>`

`FRONTEND_URL` / `FRONTEND_URLS` on the API must match the Vercel domain for CORS + Socket.IO.

---

## 4. GitHub Actions

### CI — `.github/workflows/ci.yml`

Triggers: PR + push to `main` / `master` / `develop`

1. Install dependencies  
2. Prettier (infra)  
3. Lint backend + frontend  
4. Run tests (fail stops pipeline)  
5. Build frontend artifact  
6. Build Docker images (no push)

### Deploy — `.github/workflows/deploy.yml`

Triggers: push to `main`/`master` or manual `workflow_dispatch`

1. Same quality gate (tests must pass)  
2. Push images to **GHCR** (`ghcr.io/<owner>/travelplan-backend|frontend`)  
3. Trigger **Render** deploy hook  
4. Deploy **Vercel** production  

If a secret is missing, that deploy step is skipped (safe for partial setup). Quality failures **block** deploy.

Secrets list: see `.github/SECRETS.md`.

---

## 5. Cloud deployment process

### MongoDB Atlas

1. Create cluster + database user  
2. Network access: allow Render outbound IPs (or `0.0.0.0/0` carefully)  
3. Copy connection string → Render `MONGO_URI`

### Redis

Use Render Redis, Upstash, or Redis Cloud → set `REDIS_URL`.  
**Primary deployments (staging/production and default Docker Compose) require Redis** for BullMQ workers, the document-import purge schedule, caching, and Socket.IO scale-out.  
If unset, health reports `not_configured` (yellow); the API can still serve HTTP, but recurring document-import purge does **not** run (see Documents Library jobs below).

### Qdrant and guide retrieval

Leave `KNOWLEDGE_RETRIEVAL_ENABLED`, `KNOWLEDGE_INGEST_ENABLED`, and `KNOWLEDGE_PUBLISH_ENABLED` as `false`. Leave `QDRANT_CREATE_COLLECTION` unset or `false`. Each flag turns on only when the value is exactly `true`.

Provision the collection before ingest: vector size `768`, distance `Cosine`. Use a different `QDRANT_URL` and collection for staging (`travel_knowledge_staging`) and production (`travel_knowledge`). Startup, health checks, and retrieval do not create a collection. Ingest counts points first and fails if the collection is missing.

The published local guide is not in the production database. Do not point production retrieval at the local test database. Provisioning, flags, and rollback: [backend/knowledge/CORPUS.md](backend/knowledge/CORPUS.md).

### AWS S3

1. Create bucket + IAM user with `s3:PutObject|GetObject|DeleteObject|HeadBucket`  
2. Render: `STORAGE_PROVIDER=s3`, `AWS_S3_BUCKET`, `AWS_REGION`, keys  

### Backend — Render

1. New Web Service from repo, root `backend`, or use `render.yaml`  
2. Build: `npm ci --omit=dev` · Start: `node server.js`  
3. Health check: `/api/health/live` (process is up). `/api/health` reports dependencies and returns 503 when MongoDB or Socket.IO is unhealthy.  
4. Copy **Deploy Hook** URL → GitHub secret `RENDER_DEPLOY_HOOK`  
5. Set env from `env/backend.production.example.env`  
6. `render.yaml` names the service `travelplan-api`. The frontend default host is `travel-itinerary-application-system.onrender.com`. Set `VITE_API_URL` and `VITE_SOCKET_URL` to the hostname Render actually assigns.

### Frontend — Vercel

1. Import repo; set Root Directory to `frontend` **or** use root `vercel.json`  
2. Env: `VITE_API_URL`, `VITE_SOCKET_URL`, maps key  
3. Create Vercel token + project/org IDs → GitHub secrets  
4. Pipeline runs `vercel pull/build/deploy --prod`

### Manual fallback

```bash
# Frontend
cd frontend && npm ci && npm run build
# Deploy dist/ or `vercel --prod`

# Backend on Render: git push → auto build, or curl deploy hook
```

---

## 6. Rollback strategy

| Layer | Rollback |
|-------|----------|
| Git | Revert / redeploy previous commit on `main` |
| GHCR images | Tag deploy previous SHA: `ghcr.io/.../travelplan-backend:<sha>` |
| Render | Dashboard → Deploys → **Rollback** to prior deploy |
| Vercel | Deployments → Promote previous production deployment |
| Mongo | Point-in-time restore via Atlas (enable backups in prod) |
| Compose | `docker compose down` then pull prior image tags / restore volumes |
| Guide retrieval | Set `KNOWLEDGE_RETRIEVAL_ENABLED=false` and redeploy the API. To stop one guide, set its MongoDB `publicationStatus` to `unpublished`. There is no unpublish script. |

Deployment rule: **never** merge to `main` if CI quality job is red.

Deploy order: Atlas database and user, Redis, Qdrant collection, S3 bucket, Render API with `/api/health/live` green, then Vercel with `VITE_API_URL` pointed at that API. Enable guide retrieval only after a published source exists in that same database and collection.

---

## 7. Every new file

| Path | Purpose |
|------|---------|
| `backend/Dockerfile` | Multi-stage Node 20 API image |
| `backend/.dockerignore` | Slim image context |
| `frontend/Dockerfile` | Vite build + nginx runtime |
| `frontend/nginx.conf` | SPA + `/api` + `/socket.io` proxy |
| `frontend/.dockerignore` | Slim image context |
| `docker-compose.yml` | Frontend, backend, Mongo, Redis |
| `.env.docker.example` | Compose env template |
| `env/*.example.env` | Dev / staging / prod templates |
| `.github/workflows/ci.yml` | PR/push quality + docker build |
| `.github/workflows/deploy.yml` | Prod gate, GHCR, Render, Vercel |
| `.github/SECRETS.md` | Required secrets checklist |
| `render.yaml` | Optional Render blueprint |
| `vercel.json` | Vercel build / SPA rewrites |
| `.prettierrc.json` / `.prettierignore` | Format config |
| `backend/tests/smoke.test.js` | Node smoke tests |
| `frontend/src/apiBaseUrl.helper.js` | Testable URL helper |
| `frontend/src/apiBaseUrl.helper.test.js` | Vitest coverage |
| `DEPLOYMENT.md` | This guide |

### Light touch updates (not feature rewrites)

- `backend/app.js` — multi-origin CORS via `FRONTEND_URLS`  
- `backend/socket/index.js` — same for Socket.IO  
- `backend/package.json` / `frontend/package.json` / root `package.json` — lint/test/docker scripts  
- `frontend/vite.config.js` — vitest config  
- `.gitignore` — `.env.docker`  

---

## 8. Docker architecture (summary)

Four services on `travelplan_net`: **mongo**, **redis**, **backend**, **frontend**.  
Backend waits for healthy mongo/redis. Frontend nginx reverse-proxies API/WS so the browser can use same-origin `/api`.

---

## 9. CI/CD workflow (summary)

`PR → CI (lint/test/build/docker build) → merge main → Deploy (retag/push GHCR + Render hook + Vercel prod)`.  
Failed tests abort the workflow before deploy jobs run (`needs: quality`).

---

## 10. Checklist before first production deploy

- [ ] Atlas DB + Redis + S3 ready  
- [ ] Qdrant collection created (768 / Cosine) and knowledge flags false  
- [ ] Render service alive at `/api/health/live` and dependencies checked at `/api/health`  
- [ ] Vercel site loads and calls the Render hostname in `VITE_API_URL`  
- [ ] `FRONTEND_URL` matches Vercel domain  
- [ ] Staging uses `NODE_ENV=production` with its own database, Redis, and Qdrant collection  
- [ ] GitHub Secrets filled  
- [ ] CI green on a test PR  
- [ ] Admin `ADMIN_EMAILS` set for monitoring UI  
- [ ] Document-import purge schedule verified on **staging** (section 11) — do not treat local-only Redis checks as production proof  

---

## 11. Documents Library background jobs (document-import purge)

### What runs the purge

| Deployment mode | Process role | Runs `document-import-purge` worker + scheduler? |
|-----------------|--------------|--------------------------------------------------|
| Default Compose / local `npm run dev` / Render web (`render.yaml`) | `APP_ROLE` unset → combined (`all`) | **Yes**, when Redis is reachable |
| `docker-compose.scale.yml` | `backend` / `backend-b` with `APP_ROLE=api` | **No** — API-only replicas skip BullMQ workers and schedulers |
| `docker-compose.scale.yml` | `worker` with `APP_ROLE=worker` | **Yes** — dedicated job process |

API-only replicas intentionally do **not** process document-import purge jobs so HTTP scale-out does not multiply schedulers. In scaled mode, keep the `worker` service healthy.

### Schedule

- Queue name: `document-import-purge`
- Stable scheduler id: `sched:document-import-purge`
- Interval: **every 30 minutes** (`1800000` ms), defined in `backend/queues/definitions.js` (`REPEAT_SCHEDULES`)
- Processor: `backend/jobs/documentImportPurgeJob.js` (registered in `backend/jobs/index.js`)

### Startup signals (logs)

On a process that runs jobs (`all` or `worker`), after Redis is ready look for:

- `Queue created` … `"name":"document-import-purge"`
- `Workers ready` (worker count includes this queue)
- `Scheduler registration` / `already exists` for `jobId":"sched:document-import-purge"` and `everyMs":1800000`
- `Background job scheduler ready` with `active` matching expected schedule count

When Redis is configured but temporarily unreachable (or BullMQ scheduler start fails), the process may start an **in-process** cron fallback (`documentImportPurgeScheduler`, every 30 minutes). That path is for degraded operation — primary design is BullMQ + Redis.

### When Redis is completely unconfigured

If `REDIS_URL` is unset, BullMQ is inactive and the current combined/worker startup path does **not** start the in-process document-import purge cron (only some legacy pollers). Staging and production templates expect Redis; do not rely on Redis-less mode for Documents Library cleanup.

### Authorized admin queue check (staging/ops)

With an admin session (`ADMIN_EMAILS` / admin permissions):

1. `GET /api/admin/queues` (or `/api/v1/admin/queues`)
2. Confirm schedules include `document-import-purge` / `sched:document-import-purge` with `active: true` and a 30-minute interval
3. Inspect completed/failed counts for that queue — log/metrics must not include storage keys, OCR text, or personal data

Unauthenticated calls return **401**. Do not invent credentials in automation.

### Staging-only verification procedure

Use a **dedicated staging** database, Redis, and storage prefix (e.g. `AWS_S3_PREFIX=travel-documents-staging`). Never run disposable-import purge drills against production or a shared cloud DB used by local development.

1. Deploy/start staging with Redis + a job-capable process (combined or `worker`).
2. Confirm boot logs for `sched:document-import-purge` / `everyMs: 1800000`.
3. Auth admin queues snapshot (above).
4. Wait for a recurring run **or** enqueue one job via ops tooling onto `document-import-purge`.
5. Confirm one **completed** job (return value may include numeric `scanned` / `purged` / `skippedInUse` / `failed` only).
6. Optional: create one **staging-only** pending import, expire it, run purge; confirm staging object removed and a **confirmed** document’s storage key remains (`skippedInUse` path).

### Local vs remote verification

| Evidence | Counts as |
|----------|-----------|
| Unit/integration tests (mocked storage/OCR) | Code correctness |
| Local combined process + local Redis schedule/job completion | **Local runtime only** |
| Staging/production Render (or Compose worker) logs + admin queues + completed job | Remote staging/production |

Local scheduler registration or a local completed purge job does **not** prove remote staging/production execution.

### Documents UI note (Share link)

The Documents Library preview “Share link” control currently invokes the same **download** path (signed download URL), not a separate ACL/share API. Do not document it as multi-user sharing until a dedicated share flow exists.

