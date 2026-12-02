'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Button, Card, Badge, Spinner } from '@/components/ui';
import { Dataset, ProviderConnection, ProblemType } from '@modelforge/shared';

const STEPS = ['Prompt', 'Dataset', 'Provider', 'Target & Type', 'Review'];

export default function NewModelPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [providerId, setProviderId] = useState('');
  const [problemType, setProblemType] = useState<ProblemType>('CLASSIFICATION');
  const [target, setTarget] = useState('');
  const [constraints, setConstraints] = useState({ latencyBudgetMs: 200, expectedQps: 50 });
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [providers, setProviders] = useState<ProviderConnection[]>([]);
  const [plan, setPlan] = useState<Record<string, unknown> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadRefs = async () => {
    try {
      const [d, p] = await Promise.all([
        api.get<Dataset[]>('/datasets'),
        api.get<ProviderConnection[]>('/providers'),
      ]);
      setDatasets(d);
      setProviders(p.filter((x) => x.isActive));
    } catch {
      // offline
    }
  };

  // Load dataset columns when a dataset is selected.
  const onDatasetChange = async (id: string) => {
    setDatasetId(id);
    setTarget('');
    if (!id) return;
    try {
      const ds = await api.get<Dataset>(`/datasets/${id}`);
      const cols = (ds.schema as { name: string; role: string }[]) || [];
      const targetCol = cols.find((c) => c.role === 'TARGET' || c.role === 'UNKNOWN');
      if (targetCol) setTarget(targetCol.name);
    } catch {
      // ignore
    }
  };

  const canNext = () => {
    if (step === 0) return prompt.trim().length >= 5;
    if (step === 1) return !!datasetId;
    if (step === 2) return !!providerId;
    if (step === 3) return !!target;
    return true;
  };

  const onNext = async () => {
    setError('');
    if (step === 3) {
      // Generate the plan before review.
      setSubmitting(true);
      try {
        const req = await api.post<{ id: string; planId: string | null }>('/build-requests', {
          prompt,
          providerConnectionId: providerId || null,
          datasetId: datasetId || null,
          problemType,
          targetVariable: target || null,
          constraints,
        });
        if (req.planId) {
          const p = await api.get<Record<string, unknown>>(`/build-requests/${req.id}/plan`);
          setPlan(p);
        }
        setStep(4);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setStep((s) => s + 1);
  };

  const onBack = () => setStep((s) => Math.max(0, s - 1));

  const onSubmit = async () => {
    setSubmitting(true);
    try {
      await api.post('/training-jobs', {
        requestId: plan ? String(plan.requestId) : '',
        tuning: { method: 'grid', iterations: 20 },
      });
      router.push('/models');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout>
      <h1 className="mb-6 text-2xl font-bold">Build a model</h1>

      {/* Stepper */}
      <div className="mb-6 flex items-center gap-2">
        {STEPS.map((label, i) => (
          <div key={label} className="flex items-center gap-2">
            <button
              onClick={() => i < step && setStep(i)}
              className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium transition-colors ${i <= step ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-500 dark:bg-slate-800'}`}
              aria-label={`Step ${i + 1}: ${label}`}
            >
              {i + 1}
            </button>
            <span className={`text-sm ${i === step ? 'font-semibold' : 'text-slate-500'}`}>{label}</span>
            {i < STEPS.length - 1 && <div className="mx-2 h-px w-8 bg-slate-300 dark:bg-slate-700" />}
          </div>
        ))}
      </div>

      <Card>
        {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}

        {step === 0 && (
          <div>
            <label className="label">Describe your goal</label>
            <textarea
              className="input min-h-[120px]"
              placeholder="Build a model that predicts customer churn from my CSV dataset."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
            <p className="mt-2 text-xs text-slate-500">Write what you want the model to do in plain language.</p>
          </div>
        )}

        {step === 1 && (
          <div>
            <label className="label">Select a dataset</label>
            <select className="input" value={datasetId} onChange={(e) => onDatasetChange(e.target.value)}>
              <option value="">— Choose a dataset —</option>
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.source}, v{d.version})</option>
              ))}
            </select>
            {datasets.length === 0 && <p className="mt-3 text-sm text-slate-500">No datasets yet. Upload one from the Datasets page.</p>}
          </div>
        )}

        {step === 2 && (
          <div>
            <label className="label">Select an AI provider</label>
            <select className="input" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              <option value="">— Choose a provider —</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.provider})</option>
              ))}
            </select>
            {providers.length === 0 && <p className="mt-3 text-sm text-slate-500">No provider connections. Add one from the Providers section.</p>}
          </div>
        )}

        {step === 3 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="label">Problem type</label>
              <select className="input" value={problemType} onChange={(e) => setProblemType(e.target.value as ProblemType)}>
                <option value="CLASSIFICATION">Classification</option>
                <option value="REGRESSION">Regression</option>
                <option value="CLUSTERING">Clustering</option>
                <option value="TIME_SERIES_FORECAST">Time-series forecasting</option>
                <option value="ANOMALY_DETECTION">Anomaly detection</option>
                <option value="TEXT_CLASSIFICATION">Text classification</option>
              </select>
            </div>
            <div>
              <label className="label">Target variable</label>
              <input className="input" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="e.g. churn" />
            </div>
            <div>
              <label className="label">Latency budget (ms)</label>
              <input type="number" className="input" value={constraints.latencyBudgetMs} onChange={(e) => setConstraints({ ...constraints, latencyBudgetMs: Number(e.target.value) })} />
            </div>
            <div>
              <label className="label">Expected QPS</label>
              <input type="number" className="input" value={constraints.expectedQps} onChange={(e) => setConstraints({ ...constraints, expectedQps: Number(e.target.value) })} />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800/50">
              <p className="text-sm text-slate-500">Prompt</p>
              <p className="font-medium">{prompt}</p>
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <ReviewRow label="Problem type" value={problemType} />
              <ReviewRow label="Target variable" value={target} />
              <ReviewRow label="Dataset" value={datasets.find((d) => d.id === datasetId)?.name || '—'} />
              <ReviewRow label="Provider" value={providers.find((p) => p.id === providerId)?.name || '—'} />
            </div>
            {plan && (
              <div>
                <p className="mb-2 text-sm font-medium">Generated plan</p>
                <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
                  <p><Badge tone="blue">{String(plan.problemType || problemType)}</Badge></p>
                  {Array.isArray(plan.modelCandidates) && (
                    <p className="mt-2 text-slate-600 dark:text-slate-300">
                      Candidates: {(plan.modelCandidates as { name: string }[]).map((m) => m.name).join(', ')}
                    </p>
                  )}
                  {Array.isArray(plan.evaluationMetrics) && (
                    <p className="mt-1 text-slate-600 dark:text-slate-300">
                      Metrics: {(plan.evaluationMetrics as string[]).join(', ')}
                    </p>
                  )}
                </div>
              </div>
            )}
            <p className="text-xs text-slate-500">Review the plan, then start training. You can adjust later.</p>
          </div>
        )}

        <div className="mt-6 flex justify-between">
          <Button variant="secondary" onClick={onBack} disabled={step === 0}>Back</Button>
          {step < 4 ? (
            <Button onClick={onNext} disabled={!canNext() || submitting}>
              {submitting ? <Spinner className="h-4 w-4" /> : 'Continue'}
            </Button>
          ) : (
            <Button onClick={onSubmit} disabled={submitting}>
              {submitting ? <Spinner className="h-4 w-4" /> : 'Start training'}
            </Button>
          )}
        </div>
      </Card>
    </AppLayout>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-slate-500">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}
