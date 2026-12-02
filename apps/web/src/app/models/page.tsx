'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Button, Card, Badge, EmptyState, Spinner, StatusBadge } from '@/components/ui';
import { ModelVersion, ModelComparison } from '@modelforge/shared';

export default function ModelsPage() {
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [comparison, setComparison] = useState<ModelComparison[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [m, c] = await Promise.all([
        api.get<ModelVersion[]>('/models'),
        api.get<ModelComparison[]>('/models/compare'),
      ]);
      setModels(m);
      setComparison(c);
    } catch {
      // offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const approve = async (id: string) => {
    await api.post(`/models/${id}/approve`);
    await load();
  };

  return (
    <AppLayout>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Model Registry</h1>
        <Link href="/models/new"><Button>+ Build a model</Button></Link>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner className="h-8 w-8" /></div>
      ) : models.length === 0 ? (
        <EmptyState title="No models yet" description="Build a model to populate the registry." action={<Link href="/models/new"><Button>Build a model</Button></Link>} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            {models.map((m) => (
              <Card key={m.id} className="p-4" >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-semibold">{m.name} <span className="text-slate-400">v{m.version}</span></p>
                    <p className="text-xs text-slate-500">{m.modelClass} · {m.task}</p>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {Object.entries((m.metrics as Record<string, number>) || {}).slice(0, 4).map(([k, v]) => (
                    <Badge key={k} tone="slate">{k}: {typeof v === 'number' ? v.toFixed(3) : v}</Badge>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => setSelected(m.id)}>View code</Button>
                  {m.status === 'EVALUATED' && (
                    <Button className="px-3 py-1 text-xs" onClick={() => approve(m.id)}>Approve for deployment</Button>
                  )}
                </div>
              </Card>
            ))}
          </div>

          <div className="space-y-6">
            <Card>
              <h2 className="mb-4 font-semibold">Model comparison</h2>
              {comparison.length === 0 ? (
                <p className="text-sm text-slate-500">No comparable models.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left dark:border-slate-800">
                        <th className="py-2 pr-3">Model</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Primary metric</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.map((c) => {
                        const primary = Object.values(c.metrics || {})[0];
                        return (
                          <tr key={c.modelId} className="border-b border-slate-100 dark:border-slate-800/50">
                            <td className="py-2 pr-3 font-medium">
                              {c.name} <span className="text-slate-400">v{c.version}</span>
                              {c.recommended && <Badge tone="green" className="ml-2">Recommended</Badge>}
                            </td>
                            <td className="py-2 pr-3"><StatusBadge status={c.status} /></td>
                            <td className="py-2">{typeof primary === 'number' ? primary.toFixed(3) : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {selected && (
              <Card>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="font-semibold">Generated code</h2>
                  <button onClick={() => setSelected(null)} className="text-sm text-slate-400 hover:text-slate-600">Close</button>
                </div>
                <pre className="max-h-96 overflow-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">
                  <code>{`// code for model ${selected}`}</code>
                </pre>
              </Card>
            )}
          </div>
        </div>
      )}
    </AppLayout>
  );
}
