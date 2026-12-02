'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Card, Button, StatusBadge, Badge, EmptyState, Spinner } from '@/components/ui';
import { ModelVersion, TrainingJob, Deployment } from '@modelforge/shared';

export default function DashboardPage() {
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [jobs, setJobs] = useState<TrainingJob[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [m, j, d] = await Promise.all([
          api.get<ModelVersion[]>('/models'),
          api.get<TrainingJob[]>('/training-jobs'),
          api.get<Deployment[]>('/deployments'),
        ]);
        setModels(m);
        setJobs(j);
        setDeployments(d);
      } catch {
        // backend may be offline; render empty states
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const activeDeployments = deployments.filter((d) => d.isActive && d.status === 'ACTIVE');
  const activeModels = models.filter((m) => m.isActive);

  return (
    <AppLayout>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-slate-500">Overview of your models, training, and deployments.</p>
        </div>
        <Link href="/models/new">
          <Button>+ Build a model</Button>
        </Link>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner className="h-8 w-8" /></div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-4">
          <StatCard label="Active models" value={activeModels.length} tone="blue" />
          <StatCard label="Active deployments" value={activeDeployments.length} tone="green" />
          <StatCard label="Training jobs" value={jobs.length} tone="amber" />
          <StatCard label="Total model versions" value={models.length} tone="slate" />

          <div className="md:col-span-3">
            <Card className="h-full">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold">Active deployments</h2>
                <Link href="/deployments" className="text-sm text-brand-600 hover:underline">View all</Link>
              </div>
              {activeDeployments.length === 0 ? (
                <EmptyState title="No active deployments" description="Deploy a model to see it here." />
              ) : (
                <div className="space-y-3">
                  {activeDeployments.map((d) => (
                    <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <div>
                        <p className="text-sm font-medium">{d.modelName || 'Model'}</p>
                        <p className="text-xs text-slate-500">{d.environment} · {d.endpointPath}</p>
                      </div>
                      <StatusBadge status={d.status} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card>
            <h2 className="mb-4 font-semibold">Alerts</h2>
            <div className="space-y-2">
              {jobs.filter((j) => j.status === 'FAILED').length > 0 && (
                <Badge tone="red">{jobs.filter((j) => j.status === 'FAILED').length} failed training jobs</Badge>
              )}
              {jobs.filter((j) => j.status === 'RUNNING').length > 0 && (
                <Badge tone="blue">{jobs.filter((j) => j.status === 'RUNNING').length} training in progress</Badge>
              )}
              {activeDeployments.length === 0 && <Badge tone="amber">No active endpoints</Badge>}
              {jobs.filter((j) => j.status === 'FAILED').length === 0 && activeDeployments.length > 0 && (
                <Badge tone="green">All systems operational</Badge>
              )}
            </div>
          </Card>

          <div className="md:col-span-3">
            <Card>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold">Recent training jobs</h2>
                <Link href="/models" className="text-sm text-brand-600 hover:underline">Model registry</Link>
              </div>
              {jobs.length === 0 ? (
                <EmptyState title="No training jobs yet" description="Build a model to start training." />
              ) : (
                <div className="space-y-2">
                  {jobs.slice(0, 5).map((job) => (
                    <div key={job.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <div>
                        <p className="text-sm font-medium">{job.currentStage}</p>
                        <p className="text-xs text-slate-500">{job.id.slice(0, 8)} · {job.progress}%</p>
                      </div>
                      <StatusBadge status={job.status} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </AppLayout>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number; tone: 'blue' | 'green' | 'amber' | 'slate' }) {
  const tones = {
    blue: 'text-brand-600 dark:text-brand-300',
    green: 'text-emerald-600 dark:text-emerald-300',
    amber: 'text-amber-600 dark:text-amber-300',
    slate: 'text-slate-700 dark:text-slate-200',
  };
  return (
    <Card>
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-bold ${tones[tone]}`}>{value}</p>
    </Card>
  );
}
