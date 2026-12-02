import { Injectable, Logger, BadGatewayException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * HTTP client for the Python FastAPI ML service. The backend delegates all
 * heavy ML work (profiling, preprocessing, training, evaluation, code gen,
 * sandboxed execution) to this service via a clean REST contract.
 */
@Injectable()
export class MlClientService {
  private readonly logger = new Logger(MlClientService.name);
  private readonly baseUrl: string;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('ML_SERVICE_URL') || 'http://localhost:8000').replace(/\/+$/, '');
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
      });
    } catch (e) {
      this.logger.error(`ML service unreachable: ${(e as Error).message}`);
      throw new BadGatewayException('ML service is unavailable');
    }
    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`ML service error ${res.status} on ${path}: ${text}`);
      throw new BadGatewayException(`ML service error (${res.status})`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  // ---- Dataset profiling --------------------------------------------------
  async profileDataset(params: {
    storageKey: string;
    source: string;
    columns?: string[];
  }): Promise<unknown> {
    return this.request('/v1/datasets/profile', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ---- Planning ----------------------------------------------------------
  async generatePlan(params: {
    prompt: string;
    datasetSchema: unknown;
    provider: string;
    model: string;
    constraints?: Record<string, unknown>;
  }): Promise<unknown> {
    return this.request('/v1/plans/generate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ---- Preprocessing ----------------------------------------------------
  async preprocess(params: {
    storageKey: string;
    plan: unknown;
  }): Promise<unknown> {
    return this.request('/v1/preprocessing/run', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ---- Training -----------------------------------------------------------
  async train(params: {
    jobId: string;
    datasetKey: string;
    datasetVersion: number;
    plan: unknown;
    modelCandidates: unknown[];
    tuning: { method: string; iterations: number };
  }): Promise<unknown> {
    return this.request('/v1/training/run', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async getTrainingStatus(jobId: string): Promise<unknown> {
    return this.request(`/v1/training/${jobId}/status`);
  }

  async cancelTraining(jobId: string): Promise<unknown> {
    return this.request(`/v1/training/${jobId}/cancel`, { method: 'POST' });
  }

  // ---- Evaluation --------------------------------------------------------
  async evaluate(params: {
    jobId: string;
    modelArtifactKey: string;
    plan: unknown;
  }): Promise<unknown> {
    return this.request('/v1/evaluation/run', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ---- Code generation ----------------------------------------------------
  async generateCode(params: {
    plan: unknown;
    modelClass: string;
  }): Promise<{ code: string }> {
    return this.request('/v1/code/generate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ---- Prediction --------------------------------------------------------
  async predict(params: {
    artifactKey: string;
    input: unknown;
  }): Promise<unknown> {
    return this.request('/v1/predict', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async predictBatch(params: {
    artifactKey: string;
    storageKey: string;
    jobId: string;
  }): Promise<unknown> {
    return this.request('/v1/predict/batch', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  // ---- Model card / report ----------------------------------------------
  async generateModelCard(params: {
    modelVersion: unknown;
  }): Promise<unknown> {
    return this.request('/v1/models/model-card', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }
}
