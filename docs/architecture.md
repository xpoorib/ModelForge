# ModelForge — Architecture

ModelForge is a full-stack, production-ready platform that lets users build,
train, evaluate, and deploy custom machine-learning models from a natural
language prompt. This document describes the system architecture, the
separation of services, the data flow, and the key design decisions.

## 1. High-level architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                            Browser (Next.js UI)                        │
│  Dashboard · Build wizard · Datasets · Registry · Deploy · Monitor   │
└───────────────────────────────┬──────────────────────────────────────┘
                                │  /api/*  (Next.js rewrite proxy)
┌───────────────────────────────▼──────────────────────────────────────┐
│                    API Gateway (NestJS, :4000)                        │
│  Auth · RBAC · Providers · Datasets · Build · Training · Registry    │
│  Deployments · Monitoring · Audit · Health                           │
└───┬───────────────┬───────────────┬───────────────┬───────────────────┘
    │               │               │               │
    ▼               ▼               ▼               ▼
 PostgreSQL      Redis         Object Storage   ML Service
 (pg)          (BullMQ)       (MinIO/S3/R2)   (FastAPI, :8000)
             queues ──────────► profiling · planning · preprocessing
                                 training · evaluation · codegen · predict
```

## 2. Service separation

The platform is split into three runnable applications plus shared contracts:

| Service | Stack | Port | Responsibilities |
|---------|-------|------|------------------|
| **Web** | Next.js + TypeScript + Tailwind | 3000 | All UI: dashboard, wizard, dataset profiling, training, comparison, deployment, monitoring |
| **API** | NestJS + TypeScript | 4000 | API gateway & orchestration: auth, RBAC, providers, datasets, build requests, training orchestration, model registry, deployment, monitoring, audit |
| **ML** | Python + FastAPI | 8000 | Machine learning: dataset profiling, AI planning, preprocessing, training, evaluation, code generation, sandboxed execution, prediction |
| **Shared** | TypeScript types | — | Single source of truth for the API contract (roles, providers, datasets, models, deployments) |

The **API** is the orchestration layer. It owns authentication, authorization,
persistence, audit logging, and the lifecycle of build requests. It delegates
all heavy ML work to the **ML service** over a clean REST contract, and uses
**Redis**-backed **BullMQ** queues for asynchronous jobs (profiling, planning,
training, evaluation, deployment, batch prediction).

## 3. Data flow — building a model

1. **Prompt** — The user describes the goal in the build wizard
   (e.g. *"Build a model that predicts customer churn from my CSV dataset."*).
2. **Plan** — The API creates a `BuildRequest` and calls the ML service, which
   calls the connected AI provider to produce a structured `ModelPlan`
   (problem type, target, features, preprocessing, model candidates, metrics,
   deployment requirements). A rule-based planner is the fallback when no
   provider is available.
3. **Dataset** — The user uploads a dataset (CSV/Excel/JSON/Parquet/SQL). The
   ML service profiles it (missing values, dtypes, duplicates, outliers, class
   imbalance, correlations, quality warnings).
4. **Preprocessing** — The ML service builds an sklearn pipeline (impute →
   encode → scale → outlier treatment) and splits train/val/test with
   stratification. Transformers are fit **only** on the training split to
   prevent data leakage.
5. **Training** — Candidate models (Logistic Regression, Random Forest,
   XGBoost, LightGBM, SVM) are trained with grid / random / Bayesian
   hyperparameter tuning. The best model is selected by the primary metric.
6. **Evaluation** — Accuracy, precision, recall, F1, ROC-AUC, confusion
   matrix, RMSE, MAE, R², and feature importance are computed on the held-out
   test set.
7. **Review** — A human approves the model (human-in-the-loop) before
   deployment. The model card and generated training code are stored.
8. **Deployment** — The approved model is deployed as a REST endpoint with
   authentication, rate limiting, and a versioned rollback path.
9. **Monitoring** — Prediction volume, latency, error rate, and drift are
   tracked; every security-relevant action is written to the audit log.

## 4. Event-driven job pipeline

Long-running work is decoupled from the request path via BullMQ queues:

```
ML_PROFILING ─┐
ML_PLANNING  ─┤
TRAINING     ─┼─► Redis ─► Workers ─► ML service (FastAPI)
EVALUATION   ─┤
DEPLOYMENT   ─┤
BATCH_PREDICTION ─┘
```

The training service also supports a direct fire-and-forget path so the system
remains usable without Redis in local development.

## 5. Provider-agnostic AI integration

Both the API and ML service implement a provider abstraction
(`ProviderClientFactory` / `ai_providers`) with a common interface
(`chat`, `listModels`, `healthCheck`). OpenAI-compatible providers (OpenAI,
Gemini, Azure OpenAI, custom endpoints) share one implementation; Anthropic
and Hugging Face have their own. Adding a provider requires one new client
class, not changes to the core.

## 6. Security

- **Secrets at rest** — AI provider API keys are encrypted with AES-256-GCM
  (fresh IV + auth tag per write) using a key from `SECRETS_ENCRYPTION_KEY`.
  Only masked previews (e.g. `sk-...abcd`) are ever returned to clients.
- **Authentication** — JWT access tokens (short-lived) + refresh tokens
  (rotated on use, stored hashed, revocable).
- **Authorization** — Role-based access control (Owner, Admin, Data Scientist,
  Developer, Viewer) enforced at the route level.
- **Audit** — Immutable audit log for prompt submissions, provider calls,
  dataset access, training, deployments, and secret usage.
- **Sandboxing** — AI-generated training code is executed in a RestrictedPython
  sandbox that blocks filesystem, network, and subprocess access.
- **Input validation** — Zod on the client/API boundary, Pydantic on the ML
  service. All user input is validated and sanitized.
- **No hardcoded secrets** — Everything is driven by environment variables;
  see `.env.example`.

## 7. Observability

- Structured JSON logging (pretty in dev, NDJSON in production).
- Correlation IDs attached to every request and echoed in responses,
  threaded through API → ML service → provider calls.
- Centralized exception handling with a consistent error envelope.
- OpenTelemetry, Prometheus, and Grafana are wired for distributed tracing
  and metrics (configurable via `OTEL_ENABLED`).
- A `/health` endpoint on both the API and ML service reports dependency
  status.

## 8. Reproducibility & versioning

- Every dataset is versioned; every model is a versioned record storing the
  dataset version, hyperparameters, metrics, artifacts, generated code, model
  card, and reproducibility metadata.
- Training runs are recorded as jobs with status, progress, logs, and metrics.
- Deployments are versioned with a one-click rollback to the previous active
  version.

## 9. Scalability

- The API, ML service, and web are all horizontally scalable (multiple
  replicas in Kubernetes).
- PostgreSQL handles persistence; Redis handles queues and caching; object
  storage handles datasets and artifacts.
- The ML service is stateless (artifacts in object storage), so training can
  be scaled independently.
