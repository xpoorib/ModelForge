# ModelForge

**Build, train, evaluate, and deploy custom machine-learning models from natural language.**

ModelForge removes the complexity of building ML models. Describe your goal in
plain language, connect an AI provider API, and the platform automatically
generates a model plan, training pipeline, evaluation report, and deployable
model endpoint.

## Features

- **Natural-language model building** — describe the goal, get a structured model spec.
- **AI-assisted planning** — converts a prompt into problem type, target, features, preprocessing, model candidates, metrics, and deployment requirements.
- **Multi-provider AI integration** — OpenAI, Anthropic, Google Gemini, Azure OpenAI, Hugging Face, and custom OpenAI-compatible endpoints through one provider-agnostic layer.
- **Secure secrets** — provider API keys encrypted at rest (AES-256-GCM), masked in UI/logs, with rotation and health checks.
- **Dataset management** — upload CSV, Excel, JSON, Parquet, SQL; automated profiling (missing values, types, duplicates, outliers, class imbalance, correlations, quality warnings).
- **Automated preprocessing** — missing-value handling, encoding, scaling, feature engineering, leakage-safe train/val/test splitting.
- **Model training & tuning** — Logistic Regression, Random Forest, XGBoost, LightGBM, SVM; grid / random / Bayesian hyperparameter tuning.
- **Evaluation** — accuracy, precision, recall, F1, ROC-AUC, confusion matrix, RMSE, MAE, R², feature importance.
- **Model registry & versioning** — training history, dataset versions, parameters, metrics, artifacts, reproducibility metadata, model cards.
- **Deployment** — REST endpoints with auth, rate limiting, environment selection, and one-click rollback.
- **Real-time & batch prediction** — request/response logging, latency tracking, async file processing.
- **Monitoring** — prediction volume, latency, error rate, data drift, accuracy trends.
- **Human-in-the-loop** — review and approve before production deployment.
- **Audit logs** — every security-relevant action recorded.
- **RBAC** — Owner, Admin, Data Scientist, Developer, Viewer roles across workspaces.
- **Modern accessible UI** — dark/light mode, responsive, keyboard-navigable, screen-reader friendly.

## Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js + TypeScript + Tailwind CSS |
| Backend | Node.js + NestJS + TypeScript |
| ML service | Python + FastAPI |
| ML libraries | scikit-learn, XGBoost, LightGBM, pandas, NumPy, joblib |
| Database | PostgreSQL |
| Queues | BullMQ with Redis |
| Object storage | AWS S3 / MinIO / Cloudflare R2 (S3-compatible) |
| Auth | JWT access + refresh tokens |
| Validation | Zod (TS), Pydantic (Python) |
| Observability | OpenTelemetry, structured logging, correlation IDs |
| Deployment | Docker, docker-compose, Kubernetes manifests, GitHub Actions |

## Architecture

See [`docs/architecture.md`](docs/architecture.md) for the full design.

The platform is a monorepo with three services and a shared contracts package:

```
apps/
  api/   — NestJS API gateway & orchestration (:4000)
  ml/    — Python FastAPI ML service (:8000)
  web/   — Next.js frontend (:3000)
packages/
  shared/ — shared TypeScript domain types & constants
```

## Quick start

### Prerequisites
- Node.js ≥ 20, Python ≥ 3.11
- Docker + Docker Compose (for the full stack), or run services individually

### Option A — Full stack with Docker Compose
```bash
cp .env.example .env
# edit .env and set strong JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, SECRETS_ENCRYPTION_KEY
docker compose up --build
```
This starts PostgreSQL, Redis, MinIO, the API, the ML service, and the web UI.
- Web UI: http://localhost:3000
- API: http://localhost:4000
- ML service: http://localhost:8000
- MinIO console: http://localhost:9001

### Option B — Run locally
```bash
# 1. Install dependencies
npm install
cd apps/ml && python -m venv .venv && .venv/bin/pip install -r requirements.txt && cd ../..

# 2. Start infrastructure
docker compose up -d postgres redis minio minio-init

# 3. Configure
cp .env.example .env
# set DATABASE_URL, JWT secrets, SECRETS_ENCRYPTION_KEY, etc.

# 4. Migrate & seed the database
npm run db:migrate -w @modelforge/api
npm run db:seed   -w @modelforge/api

# 5. Run all services
npm run dev
```

### Demo credentials
After seeding: `admin@modelforge.dev` / `password123` (Owner),
`ds@modelforge.dev` / `password123` (Data Scientist).

## Connecting an AI provider

1. In the UI, connect an AI provider (e.g. OpenAI) with your API key. The key
   is encrypted at rest; only a masked preview is stored/displayed.
2. The provider is used for AI-assisted model planning and code generation.
3. Run a health check to confirm connectivity. Keys can be rotated anytime.

If no provider key is available, ModelForge falls back to a deterministic
rule-based planner so the pipeline still works end to end.

## API overview

The NestJS backend exposes a REST API under `/`:

| Area | Endpoints |
|------|-----------|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password/forgot`, `POST /auth/password/reset`, `GET/PUT /auth/me` |
| Workspaces | `GET/POST /workspaces`, `GET /workspaces/:id`, member management |
| Providers | `GET /providers/descriptors`, `GET/POST /providers`, rotate/health/models |
| Datasets | `GET/POST /datasets`, `POST /datasets/upload`, `POST /datasets/:id/profile` |
| Build | `GET/POST /build-requests`, `GET /build-requests/:id/plan` |
| Training | `GET/POST /training-jobs`, `GET /training-jobs/:id`, cancel |
| Registry | `GET /models`, `GET /models/compare`, `GET /models/:id`, approve/reject, model card/code |
| Deployments | `GET/POST /deployments`, rollback, predict, batch predict, monitoring |
| Audit | `GET /audit-logs` |
| Health | `GET /health` |

The ML service (`:8000`) exposes the ML pipeline under `/v1/...` (profiling,
planning, preprocessing, training, evaluation, code, predict, model-card).

## Project structure

```
ModelForge/
├── apps/
│   ├── api/           # NestJS backend
│   │   ├── src/
│   │   │   ├── auth/  # registration, login, refresh, password reset
│   │   │   ├── workspaces/  # orgs, workspaces, RBAC
│   │   │   ├── providers/   # provider abstraction + encrypted secrets
│   │   │   ├── datasets/    # upload, storage, profiling
│   │   │   ├── build/       # build requests & AI plans
│   │   │   ├── training/    # training orchestration
│   │   │   ├── registry/    # model versions, comparison, approval
│   │   │   ├── deployments/ # deployment, prediction, monitoring
│   │   │   ├── audit/       # audit logging
│   │   │   ├── queues/      # BullMQ processors
│   │   │   ├── database/    # pg data layer + SQL schema
│   │   │   ├── storage/     # S3-compatible storage client
│   │   │   ├── ml/          # ML service HTTP client
│   │   │   └── common/      # crypto, guards, interceptors, filters
│   │   └── prisma/schema.prisma  # authoritative data model
│   ├── ml/            # Python FastAPI ML service
│   │   └── app/
│   │       ├── main.py       # FastAPI app & routes
│   │       ├── datasets.py   # loading & profiling
│   │       ├── planning.py   # AI-assisted model planning
│   │       ├── preprocessing.py
│   │       ├── training.py   # training & tuning
│   │       ├── evaluation.py
│   │       ├── codegen.py    # training code generation
│   │       ├── sandbox.py    # sandboxed execution
│   │       ├── prediction.py
│   │       ├── model_card.py
│   │       ├── ai_providers.py
│   │       └── storage.py
│   └── web/           # Next.js frontend
│       └── src/
│           ├── app/          # pages (dashboard, wizard, datasets, ...)
│           ├── components/   # UI primitives, layout, theme
│           └── lib/          # API client, auth store
├── packages/shared/   # shared TypeScript domain types
├── infra/k8s/         # Kubernetes manifests
├── docs/              # architecture documentation
├── docker-compose.yml
└── .env.example
```

## Configuration

All configuration is environment-driven. Copy `.env.example` to `.env` and set:
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (generate with `openssl rand -hex 32`)
- `SECRETS_ENCRYPTION_KEY` (32-byte hex key for AES-256-GCM)
- `DATABASE_URL`, `REDIS_URL`
- `STORAGE_*` (MinIO/S3/R2)
- `ML_SERVICE_URL`, provider API keys (optional; prefer per-workspace keys)

Never commit real secrets.

## Development

```bash
npm run dev:api   # NestJS watch mode
npm run dev:web   # Next.js dev server
npm run dev:ml    # uvicorn ML service
npm run build     # build all workspaces
npm run lint      # lint all workspaces
npm run test      # run test suites
```

## Deployment

- **Docker Compose** — `docker compose up --build` (full stack for local/staging).
- **Kubernetes** — `kubectl apply -f infra/k8s/` (namespace, infra, apps).
- **CI/CD** — `.github/workflows/ci.yml` builds and verifies all three services and Docker images on every push/PR.

## License

MIT
