'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Card, EmptyState, Spinner, Badge } from '@/components/ui';

interface MonitoringGroup {
  deploymentId: string;
  modelName: string;
  environment: string;
  endpointPath: string;
  snapshots: {
    timestamp: string;
    predictionCount: number;
    errorRate: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    dataDriftScore: number;
    predictionDriftScore: number;
    accuracy: number | null;
  }[];
}

export default function MonitoringPage() {
  const [groups, setGroups] = useState<MonitoringGroup[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const m = await api.get<MonitoringGroup[]>('/deployments/monitoring');
        setGroups(m);
      } catch {
        // offline
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <AppLayout>
        <div className="flex justify-center py-12"><Spinner className="h-8 w-8" /></div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <h1 className="mb-6 text-2xl font-bold">Monitoring</h1>
      {groups.length === 0 ? (
        <EmptyState title="No active deployments to monitor" description="Deploy a model to see live monitoring metrics." />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => {
            const latest = g.snapshots[0];
            const totalPredictions = g.snapshots.reduce((sum, s) => sum + s.predictionCount, 0);
            return (
              <Card key={g.deploymentId}>
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <p className="font-semibold">{g.modelName}</p>
                    <p className="text-xs text-slate-500">{g.environment} · {g.endpointPath}</p>
                  </div>
                  <Badge tone={latest && latest.errorRate > 0.05 ? 'red' : 'green'}>
                    {latest ? `${(latest.errorRate * 100).toFixed(1)}% error rate` : 'No data'}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                  <Metric label="Predictions" value={String(totalPredictions)} />
                  <Metric label="Avg latency" value={latest ? `${latest.avgLatencyMs.toFixed(0)}ms` : '—'} />
                  <Metric label="P95 latency" value={latest ? `${latest.p95LatencyMs.toFixed(0)}ms` : '—'} />
                  <Metric label="Data drift" value={latest ? `${latest.dataDriftScore.toFixed(2)}` : '—'} tone={latest && latest.dataDriftScore > 0.5 ? 'red' : 'slate'} />
                  <Metric label="Accuracy" value={latest && latest.accuracy != null ? latest.accuracy.toFixed(3) : '—'} />
                </div>

                {g.snapshots.length > 0 && (
                  <div className="mt-4 h-40">
                    <LatencyChart snapshots={g.snapshots.slice(0, 30)} />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </AppLayout>
  );
}

function Metric({ label, value, tone = 'slate' }: { label: string; value: string; tone?: 'slate' | 'red' }) {
  const color = tone === 'red' ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-200';
  return (
    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-semibold ${color}`}>{value}</p>
    </div>
  );
}

function LatencyChart({ snapshots }: { snapshots: MonitoringGroup['snapshots'] }) {
  const max = Math.max(...snapshots.map((s) => s.avgLatencyMs), 1);
  return (
    <svg className="w-full" viewBox="0 0 300 160" preserveAspectRatio="none">
      <polyline
        fill="none"
        stroke="#3478f6"
        strokeWidth="2"
        points={snapshots.map((s, i) => {
          const x = (i / Math.max(snapshots.length - 1, 1)) * 300;
          const y = 160 - (s.avgLatencyMs / max) * 140 - 10;
          return `${x},${y}`;
        }).join(' ')}
      />
      {snapshots.map((s, i) => {
        const x = (i / Math.max(snapshots.length - 1, 1)) * 300;
        const y = 160 - (s.avgLatencyMs / max) * 140 - 10;
        return <circle key={i} cx={x} cy={y} r="2" fill="#3478f6" />;
      })}
    </svg>
  );
}
