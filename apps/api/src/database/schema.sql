-- ModelForge — PostgreSQL schema (raw SQL migration)
-- Derived from Prisma schema; used by the pg-based data layer.
-- Run via: npm run db:migrate  (apps/api/src/database/migrate.ts)

-- Enable UUID generation without the pgcrypto extension dependency at runtime.
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- Users & auth
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email             TEXT NOT NULL UNIQUE,
  password_hash     TEXT NOT NULL,
  display_name      TEXT NOT NULL,
  avatar_url        TEXT,
  is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status            TEXT NOT NULL DEFAULT 'ACTIVE',
  last_login_at     TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  ip_address         TEXT,
  user_agent         TEXT,
  expires_at         TIMESTAMPTZ NOT NULL,
  revoked            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(refresh_token_hash);

CREATE TABLE IF NOT EXISTS password_resets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON password_resets(user_id);

-- ---------------------------------------------------------------------------
-- Organizations & workspaces (RBAC)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL UNIQUE,
  creator_id UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspaces (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  slug            TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL,
  email        TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id ON workspace_members(user_id);

-- ---------------------------------------------------------------------------
-- AI provider connections & encrypted secrets
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS provider_connections (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider           TEXT NOT NULL,
  name               TEXT NOT NULL,
  api_key_encrypted  TEXT NOT NULL,
  iv                 TEXT NOT NULL,
  auth_tag           TEXT NOT NULL,
  key_masked         TEXT NOT NULL,
  base_url           TEXT,
  default_model      TEXT,
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  usage_limit        INTEGER,
  usage_this_month   INTEGER NOT NULL DEFAULT 0,
  last_health_check_at TIMESTAMPTZ,
  last_health_status TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_provider_connections_workspace ON provider_connections(workspace_id);

-- ---------------------------------------------------------------------------
-- Datasets
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS datasets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  row_count    INTEGER NOT NULL DEFAULT 0,
  column_count INTEGER NOT NULL DEFAULT 0,
  size_bytes   BIGINT NOT NULL DEFAULT 0,
  schema_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  tags        TEXT[] NOT NULL DEFAULT '{}',
  version     INTEGER NOT NULL DEFAULT 1,
  created_by  UUID NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_datasets_workspace ON datasets(workspace_id);

-- ---------------------------------------------------------------------------
-- Model-building requests & AI plans
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS build_requests (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id          UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by            UUID NOT NULL REFERENCES users(id),
  prompt                TEXT NOT NULL,
  provider_connection_id UUID REFERENCES provider_connections(id) ON DELETE SET NULL,
  dataset_id            UUID REFERENCES datasets(id) ON DELETE SET NULL,
  problem_type          TEXT,
  target_variable       TEXT,
  constraints           JSONB NOT NULL DEFAULT '{}'::jsonb,
  status                TEXT NOT NULL DEFAULT 'PENDING',
  plan_id               UUID,
  error_message         TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_build_requests_workspace ON build_requests(workspace_id);
CREATE INDEX IF NOT EXISTS idx_build_requests_status ON build_requests(status);

CREATE TABLE IF NOT EXISTS model_plans (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id              UUID NOT NULL UNIQUE REFERENCES build_requests(id) ON DELETE CASCADE,
  workspace_id            UUID NOT NULL,
  prompt                  TEXT NOT NULL,
  problem_type            TEXT NOT NULL,
  target_variable         TEXT,
  features_json           JSONB NOT NULL DEFAULT '[]'::jsonb,
  preprocessing_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_candidates_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluation_metrics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  deployment_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
  estimated_train_time_sec INTEGER NOT NULL DEFAULT 0,
  rationale               TEXT NOT NULL DEFAULT '',
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_model_plans_workspace ON model_plans(workspace_id);

-- ---------------------------------------------------------------------------
-- Training jobs & model registry (versioning)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS training_jobs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id      UUID NOT NULL REFERENCES build_requests(id) ON DELETE CASCADE,
  workspace_id    UUID NOT NULL,
  dataset_id      TEXT NOT NULL,
  dataset_version INTEGER NOT NULL,
  status          TEXT NOT NULL DEFAULT 'QUEUED',
  progress        INTEGER NOT NULL DEFAULT 0,
  current_stage   TEXT NOT NULL DEFAULT 'QUEUED',
  logs_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
  metrics_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  best_model_id   UUID,
  started_at      TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_training_jobs_request ON training_jobs(request_id);
CREATE INDEX IF NOT EXISTS idx_training_jobs_workspace ON training_jobs(workspace_id);

CREATE TABLE IF NOT EXISTS model_versions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id                 UUID NOT NULL DEFAULT gen_random_uuid(),
  workspace_id             UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name                     TEXT NOT NULL,
  version                  INTEGER NOT NULL,
  task                     TEXT NOT NULL,
  model_class              TEXT NOT NULL,
  status                   TEXT NOT NULL DEFAULT 'DRAFT',
  metrics_json             JSONB NOT NULL DEFAULT '{}'::jsonb,
  feature_importance_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
  dataset_id               UUID NOT NULL REFERENCES datasets(id),
  dataset_version          INTEGER NOT NULL,
  hyperparameters_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  artifact_key             TEXT NOT NULL,
  code                     TEXT NOT NULL DEFAULT '',
  model_card_json          JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active                BOOLEAN NOT NULL DEFAULT FALSE,
  created_by               UUID NOT NULL REFERENCES users(id),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name, version)
);
CREATE INDEX IF NOT EXISTS idx_model_versions_workspace ON model_versions(workspace_id);
CREATE INDEX IF NOT EXISTS idx_model_versions_model_id ON model_versions(model_id);

-- ---------------------------------------------------------------------------
-- Deployment & monitoring
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS deployments (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id     UUID NOT NULL REFERENCES model_versions(id) ON DELETE CASCADE,
  workspace_id         UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  environment          TEXT NOT NULL DEFAULT 'STAGING',
  endpoint_path        TEXT NOT NULL,
  base_url             TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'PENDING',
  auth_required        BOOLEAN NOT NULL DEFAULT TRUE,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  version              INTEGER NOT NULL DEFAULT 1,
  is_active            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (model_version_id, environment, version)
);
CREATE INDEX IF NOT EXISTS idx_deployments_workspace ON deployments(workspace_id);
CREATE INDEX IF NOT EXISTS idx_deployments_status ON deployments(status);

CREATE TABLE IF NOT EXISTS monitoring_snapshots (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deployment_id          UUID NOT NULL REFERENCES deployments(id) ON DELETE CASCADE,
  timestamp              TIMESTAMPTZ NOT NULL DEFAULT now(),
  prediction_count       INTEGER NOT NULL DEFAULT 0,
  error_rate             REAL NOT NULL DEFAULT 0,
  avg_latency_ms         REAL NOT NULL DEFAULT 0,
  p95_latency_ms         REAL NOT NULL DEFAULT 0,
  data_drift_score       REAL NOT NULL DEFAULT 0,
  prediction_drift_score REAL NOT NULL DEFAULT 0,
  accuracy               REAL
);
CREATE INDEX IF NOT EXISTS idx_monitoring_snapshots_deployment ON monitoring_snapshots(deployment_id);

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  UUID REFERENCES workspaces(id) ON DELETE SET NULL,
  actor_user_id UUID,
  actor_email   TEXT,
  action        TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id   UUID,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_workspace ON audit_logs(workspace_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
