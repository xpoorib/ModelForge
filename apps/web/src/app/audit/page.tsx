'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Card, Badge, EmptyState, Spinner } from '@/components/ui';

interface AuditRow {
  id: string;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export default function AuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const params = actionFilter ? `?action=${encodeURIComponent(actionFilter)}` : '';
      const data = await api.get<{ data: AuditRow[] }>(`/audit-logs${params}`);
      setRows(data.data);
    } catch {
      // offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [actionFilter]);

  return (
    <AppLayout>
      <h1 className="mb-6 text-2xl font-bold">Audit Logs</h1>

      <Card>
        <div className="mb-4 flex gap-2">
          <select className="input max-w-xs" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
            <option value="">All actions</option>
            <option value="USER_LOGIN">User login</option>
            <option value="BUILD_REQUEST_CREATED">Build request</option>
            <option value="AI_PLAN_GENERATED">AI plan</option>
            <option value="DATASET_UPLOADED">Dataset upload</option>
            <option value="TRAINING_STARTED">Training</option>
            <option value="MODEL_DEPLOYED">Deployment</option>
            <option value="SECRET_ROTATED">Secret rotation</option>
            <option value="PREDICTION_REQUESTED">Prediction</option>
          </select>
          <Badge tone="slate">{rows.length} events</Badge>
        </div>

        {loading ? (
          <div className="flex justify-center py-8"><Spinner className="h-6 w-6" /></div>
        ) : rows.length === 0 ? (
          <EmptyState title="No audit events" description="Security-relevant actions will be logged here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3">When</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Resource</th>
                  <th className="py-2">IP</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/50">
                    <td className="py-2 pr-3 text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                    <td className="py-2 pr-3">{r.actorEmail || 'system'}</td>
                    <td className="py-2 pr-3"><Badge tone="blue">{r.action}</Badge></td>
                    <td className="py-2 pr-3 text-slate-500">{r.resourceType}</td>
                    <td className="py-2 text-slate-500">{r.ipAddress || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </AppLayout>
  );
}
