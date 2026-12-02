/**
 * ModelForge — shared domain types and constants.
 *
 * These are intentionally framework-agnostic so the NestJS backend, the Next.js
 * frontend, and any future service can share a single source of truth for the
 * API contract.
 */

// ---------------------------------------------------------------------------
// Roles & access control
// ---------------------------------------------------------------------------
export const ROLES = [
  'OWNER',
  'ADMIN',
  'DATA_SCIENTIST',
  'DEVELOPER',
  'VIEWER',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LEVELS: Record<Role, number> = {
  OWNER: 100,
  ADMIN: 90,
  DATA_SCIENTIST: 70,
  DEVELOPER: 50,
  VIEWER: 10,
};

export function roleAtLeast(role: Role, required: Role): boolean {
  return ROLE_LEVELS[role] >= ROLE_LEVELS[required];
}

// ---------------------------------------------------------------------------
// Organizations & workspaces
// ---------------------------------------------------------------------------
export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface Workspace {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  email: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Users & auth
// ---------------------------------------------------------------------------
export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  isEmailVerified: boolean;
  status: 'ACTIVE' | 'DISABLED' | 'PENDING';
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

// ---------------------------------------------------------------------------
// AI providers & secrets
// ---------------------------------------------------------------------------
export const AI_PROVIDERS = [
  'openai',
  'anthropic',
  'gemini',
  'azure_openai',
  'huggingface',
  'custom_openai',
] as const;
export type AiProviderId = (typeof AI_PROVIDERS)[number];

export interface ProviderDescriptor {
  id: AiProviderId;
  label: string;
  /** Whether the provider uses the OpenAI-compatible chat/completions protocol. */
  openaiCompatible: boolean;
  supportsModelsList: boolean;
  docsUrl: string;
}

export const PROVIDER_DESCRIPTORS: Record<AiProviderId, ProviderDescriptor> = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    openaiCompatible: true,
    supportsModelsList: true,
    docsUrl: 'https://platform.openai.com/docs/api-reference',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    openaiCompatible: false,
    supportsModelsList: true,
    docsUrl: 'https://docs.anthropic.com/en/api',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    openaiCompatible: true,
    supportsModelsList: true,
    docsUrl: 'https://ai.google.dev/gemini-api/docs',
  },
  azure_openai: {
    id: 'azure_openai',
    label: 'Azure OpenAI',
    openaiCompatible: true,
    supportsModelsList: true,
    docsUrl: 'https://learn.microsoft.com/azure/ai-services/openai/',
  },
  huggingface: {
    id: 'huggingface',
    label: 'Hugging Face',
    openaiCompatible: false,
    supportsModelsList: true,
    docsUrl: 'https://huggingface.co/docs/api-inference',
  },
  custom_openai: {
    id: 'custom_openai',
    label: 'Custom OpenAI-compatible',
    openaiCompatible: true,
    supportsModelsList: true,
    docsUrl: 'https://platform.openai.com/docs/api-reference',
  },
};

export interface ProviderConnection {
  id: string;
  workspaceId: string;
  provider: AiProviderId;
  name: string;
  /** Masked key preview, e.g. "sk-...abcd". Never the raw key. */
  keyMasked: string;
  /** Whether the connection is currently usable. */
  isActive: boolean;
  /** Optional usage cap (requests/month). null = unlimited. */
  usageLimit: number | null;
  usageThisMonth: number;
  lastHealthCheckAt: string | null;
  lastHealthStatus: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY' | 'UNKNOWN' | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Datasets
// ---------------------------------------------------------------------------
export type DatasetSource =
  | 'CSV'
  | 'EXCEL'
  | 'JSON'
  | 'PARQUET'
  | 'SQL'
  | 'GOOGLE_SHEETS'
  | 'S3';

export interface Dataset {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  source: DatasetSource;
  /** Object storage key / URI of the stored dataset. */
  storageKey: string;
  rowCount: number;
  columnCount: number;
  sizeBytes: number;
  schema: DatasetColumn[];
  tags: string[];
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatasetColumn {
  name: string;
  dtype: string;
  role: 'FEATURE' | 'TARGET' | 'ID' | 'UNKNOWN';
  missing: number;
  missingRatio: number;
  unique: number;
  sampleValues: (string | number | boolean | null)[];
}

// ---------------------------------------------------------------------------
// Model-building requests & plans
// ---------------------------------------------------------------------------
export type ProblemType =
  | 'CLASSIFICATION'
  | 'REGRESSION'
  | 'CLUSTERING'
  | 'TIME_SERIES_FORECAST'
  | 'RECOMMENDATION'
  | 'ANOMALY_DETECTION'
  | 'TEXT_CLASSIFICATION';

export type ModelTaskCategory =
  | 'CLASSIFICATION'
  | 'REGRESSION'
  | 'CLUSTERING'
  | 'FORECASTING'
  | 'RECOMMENDATION'
  | 'ANOMALY_DETECTION'
  | 'TEXT_CLASSIFICATION';

export interface ModelPlan {
  id: string;
  requestId: string;
  workspaceId: string;
  prompt: string;
  problemType: ProblemType;
  targetVariable: string | null;
  features: string[];
  preprocessing: PreprocessingStep[];
  modelCandidates: ModelCandidate[];
  evaluationMetrics: string[];
  deploymentRequirements: DeploymentRequirements;
  estimatedTrainTimeSec: number;
  rationale: string;
  createdAt: string;
  updatedAt: string;
}

export interface PreprocessingStep {
  type:
    | 'MISSING_VALUE_HANDLING'
    | 'ENCODING'
    | 'SCALING'
    | 'FEATURE_ENGINEERING'
    | 'OUTLIER_TREATMENT'
    | 'CLASS_BALANCE'
    | 'SPLIT';
  description: string;
  config: Record<string, unknown>;
}

export interface ModelCandidate {
  name: string;
  family: 'TRADITIONAL' | 'DEEP';
  library: string;
  rationale: string;
  hyperparameters: Record<string, unknown>;
}

export interface DeploymentRequirements {
  latencyBudgetMs: number;
  expectedQps: number;
  needsAuth: boolean;
  environment: 'STAGING' | 'PRODUCTION';
}

export type BuildRequestStatus =
  | 'PENDING'
  | 'PLANNING'
  | 'AWAITING_DATA'
  | 'PROFILING'
  | 'PREPROCESSING'
  | 'TRAINING'
  | 'EVALUATING'
  | 'AWAITING_REVIEW'
  | 'READY'
  | 'DEPLOYED'
  | 'FAILED'
  | 'CANCELLED';

export interface BuildRequest {
  id: string;
  workspaceId: string;
  createdBy: string;
  prompt: string;
  providerConnectionId: string | null;
  datasetId: string | null;
  problemType: ProblemType | null;
  targetVariable: string | null;
  constraints: Record<string, unknown>;
  status: BuildRequestStatus;
  planId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Training, evaluation, model registry
// ---------------------------------------------------------------------------
export type TrainingStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED';

export interface TrainingJob {
  id: string;
  requestId: string;
  workspaceId: string;
  datasetId: string;
  datasetVersion: number;
  status: TrainingStatus;
  progress: number;
  currentStage: string;
  logs: string[];
  metrics: Record<string, number>;
  bestModelId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface ModelVersion {
  id: string;
  modelId: string;
  workspaceId: string;
  name: string;
  version: number;
  task: ModelTaskCategory;
  modelClass: string;
  status: 'DRAFT' | 'EVALUATED' | 'APPROVED' | 'DEPLOYED' | 'ARCHIVED';
  metrics: Record<string, number>;
  featureImportance: FeatureImportance[];
  datasetId: string;
  datasetVersion: number;
  hyperparameters: Record<string, unknown>;
  artifactKey: string;
  code: string;
  modelCard: ModelCard;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeatureImportance {
  feature: string;
  importance: number;
}

export interface ModelCard {
  title: string;
  summary: string;
  problemType: ProblemType;
  intendedUse: string;
  trainingData: string;
  evaluationMetrics: Record<string, number>;
  limitations: string[];
  ethicalConsiderations: string[];
  tags: string[];
}

export interface ModelComparison {
  modelId: string;
  version: number;
  name: string;
  status: string;
  metrics: Record<string, number>;
  trainingTimeSec: number;
  featureImportance: FeatureImportance[];
  recommended: boolean;
}

// ---------------------------------------------------------------------------
// Deployment & monitoring
// ---------------------------------------------------------------------------
export type DeploymentEnvironment = 'STAGING' | 'PRODUCTION';

export interface Deployment {
  id: string;
  modelVersionId: string;
  modelName?: string;
  modelVersion?: number;
  workspaceId: string;
  environment: DeploymentEnvironment;
  endpointPath: string;
  baseUrl: string;
  status: 'PENDING' | 'DEPLOYING' | 'ACTIVE' | 'ROLLED_BACK' | 'FAILED' | 'INACTIVE';
  authRequired: boolean;
  rateLimitPerMinute: number;
  version: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MonitoringSnapshot {
  deploymentId: string;
  timestamp: string;
  predictionCount: number;
  errorRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  dataDriftScore: number;
  predictionDriftScore: number;
  accuracy: number | null;
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------
export interface AuditLog {
  id: string;
  workspaceId: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------
export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  hasNext: boolean;
}

export interface ApiError {
  statusCode: number;
  message: string;
  error: string;
  correlationId?: string;
}
