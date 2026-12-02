'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Button, Card, Badge, EmptyState, Spinner, StatusBadge, Modal } from '@/components/ui';
import { Deployment, ModelVersion } from '@modelforge/shared';

export default function DeploymentsPage() {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDeploy, setShowDeploy] = useState(false);
  const [deployForm, setDeployForm] = useState({ modelVersionId: '', environment: 'STAGING' as 'STAGING' | 'PRODUCTION', authRequired: true, rateLimitPerMinute: 60 });
  const [testing, setTesting] = useState<{ id: string; result: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [d, m] = await Promise.all([
        api.get<Deployment[]>('/deployments'),
        api.get<ModelVersion[]>('/models'),
      ]);
      setDeployments(d);
      setModels(m.filter((x) => x.status === 'APPROVED'));
    } catch {
      // offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const onDeploy = async () => {
    if (!deployForm.modelVersionId) return;
    try {
      await api.post('/deployments', deployForm);
      setShowDeploy(false);
      await load();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const onRollback = async (id: string) => {
    if (!confirm('Roll back this deployment to the previous active version?')) return;
    await api.post(`/deployments/${id}/rollback`);
    await load();
  };

  const onTest = async (d: Deployment) => {
    setTesting({ id: d.id, result: 'Loading…' });
    try {
      const res = await api.post<{ prediction: unknown; latencyMs: number }>(`/deployments/${d.id}/predict`, { input: {} });
      setTesting({ id: d.id, result: `Prediction: ${JSON.stringify(res.prediction)} · ${res.latencyMs}ms` });
    } catch (e) {
      setTesting({ id: d.id, result: `Error: ${(e as Error).message}` });
    }
  };

  return (
    <AppLayout>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Deployments</h1>
        <Button onClick={() => setShowDeploy(true)} disabled={models.length === 0}>+ Deploy model</Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner className="h-8 w-8" /></div>
      ) : deployments.length === 0 ? (
        <EmptyState title="No deployments" description="Deploy an approved model to create a live endpoint." />
      ) : (
        <div className="space-y-4">
          {deployments.map((d) => (
            <Card key={d.id} className="p-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-semibold">{d.modelName || 'Model'} <Badge tone="slate" className="ml-2">v{d.version}</Badge></p>
                  <p className="text-xs text-slate-500">{d.environment} · {d.endpointPath} · auth: {d.authRequired ? 'on' : 'off'} · {d.rateLimitPerMinute} req/min</p>
                </div>
                <StatusBadge status={d.status} />
              </div>
              {testing?.id === d.id && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{testing.result}</p>}
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => onTest(d)}>Test prediction</Button>
                {d.isActive && d.status === 'ACTIVE' && (
                  <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => onRollback(d.id)}>Rollback</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={showDeploy} onClose={() => setShowDeploy(false)} title="Deploy a model">
        <div className="space-y-4">
          <div>
            <label className="label">Approved model</label>
            <select className="input" value={deployForm.modelVersionId} onChange={(e) => setDeployForm({ ...deployForm, modelVersionId: e.target.value })}>
              <option value="">— Select model —</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.name} v{m.version}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Environment</label>
            <select className="input" value={deployForm.environment} onChange={(e) => setDeployForm({ ...deployForm, environment: e.target.value as 'STAGING' | 'PRODUCTION' })}>
              <option value="STAGING">Staging</option>
              <option value="PRODUCTION">Production</option>
            </select>
          </div>
          <div>
            <label className="label">Require authentication</label>
            <select className="input" value={String(deployForm.authRequired)} onChange={(e) => setDeployForm({ ...deployForm, authRequired: e.target.value === 'true' })}>
              <option value="true">Yes</option>
              <option value="false">No</option>
            </select>
          </div>
          <div>
            <label className="label">Rate limit (requests/min)</label>
            <input type="number" className="input" value={deployForm.rateLimitPerMinute} onChange={(e) => setDeployForm({ ...deployForm, rateLimitPerMinute: Number(e.target.value) })} />
          </div>
          <Button onClick={onDeploy} className="w-full">Deploy</Button>
        </div>
      </Modal>
    </AppLayout>
  );
}
