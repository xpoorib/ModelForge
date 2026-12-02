'use client';

import { useEffect, useRef, useState } from 'react';
import { api, ApiRequestError } from '@/lib/api-client';
import { AppLayout } from '@/components/layout';
import { Button, Card, Badge, EmptyState, Spinner, StatusBadge } from '@/components/ui';
import { Dataset, DatasetSource } from '@modelforge/shared';

export default function DatasetsPage() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ name: '', description: '', source: 'CSV' as DatasetSource });

  const load = async () => {
    setLoading(true);
    try {
      const d = await api.get<Dataset[]>('/datasets');
      setDatasets(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const onUpload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file || !form.name) {
      setError('Provide a name and a file.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const buf = await file.arrayBuffer();
      await api.post('/datasets/upload', JSON.stringify({
        name: form.name,
        description: form.description,
        source: form.source,
        content: btoa(String.fromCharCode(...new Uint8Array(buf))),
      }));
      setForm({ name: '', description: '', source: 'CSV' });
      if (fileRef.current) fileRef.current.value = '';
      await load();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : (e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const onProfile = async (id: string) => {
    setProfileFor(id);
    setProfile(null);
    try {
      const p = await api.post<Record<string, unknown>>(`/datasets/${id}/profile`);
      setProfile(p);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProfileFor(null);
    }
  };

  return (
    <AppLayout>
      <h1 className="mb-6 text-2xl font-bold">Datasets</h1>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <h2 className="mb-4 font-semibold">Upload dataset</h2>
          {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}
          <div className="space-y-3">
            <div>
              <label className="label">Name</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label">Source type</label>
              <select className="input" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as DatasetSource })}>
                <option value="CSV">CSV</option>
                <option value="EXCEL">Excel</option>
                <option value="JSON">JSON</option>
                <option value="PARQUET">Parquet</option>
                <option value="SQL">SQL</option>
              </select>
            </div>
            <div>
              <label className="label">Description</label>
              <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div>
              <label className="label">File</label>
              <input ref={fileRef} type="file" className="input" accept=".csv,.xlsx,.json,.parquet,.sql" />
            </div>
            <Button onClick={onUpload} disabled={uploading}>
              {uploading ? <Spinner className="h-4 w-4" /> : 'Upload'}
            </Button>
          </div>
        </Card>

        <div className="lg:col-span-2">
          <Card>
            <h2 className="mb-4 font-semibold">Your datasets</h2>
            {loading ? (
              <div className="flex justify-center py-8"><Spinner className="h-6 w-6" /></div>
            ) : datasets.length === 0 ? (
              <EmptyState title="No datasets" description="Upload a dataset to start building models." />
            ) : (
              <div className="space-y-3">
                {datasets.map((d) => (
                  <div key={d.id} className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium">{d.name}</p>
                        <p className="text-xs text-slate-500">{d.rowCount} rows · {d.columnCount} columns · v{d.version}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone="slate">{d.source}</Badge>
                        <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => onProfile(d.id)} disabled={profileFor === d.id}>
                          {profileFor === d.id ? <Spinner className="h-3 w-3" /> : 'Profile'}
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {profile && (
            <Card className="mt-6">
              <h2 className="mb-4 font-semibold">Data quality profile</h2>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Rows" value={String(profile.rowCount)} />
                <Stat label="Columns" value={String(profile.columnCount)} />
                <Stat label="Duplicates" value={String(profile.duplicates)} />
                <Stat label="Warnings" value={String((profile.warnings as string[])?.length || 0)} />
              </div>

              {((profile.warnings as string[]) || []).length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-sm font-medium">Warnings</p>
                  <ul className="space-y-1 text-sm text-amber-700 dark:text-amber-300">
                    {(profile.warnings as string[]).map((w, i) => <li key={i}>• {w}</li>)}
                  </ul>
                </div>
              )}

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-slate-800">
                      <th className="py-2 pr-3">Column</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Missing</th>
                      <th className="py-2">Unique</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((profile.columns as { name: string; dtype: string; missing: number; missingRatio: number; unique: number }[]) || []).map((c) => (
                      <tr key={c.name} className="border-b border-slate-100 dark:border-slate-800/50">
                        <td className="py-2 pr-3 font-medium">{c.name}</td>
                        <td className="py-2 pr-3 text-slate-500">{c.dtype}</td>
                        <td className="py-2 pr-3">{c.missing} ({(c.missingRatio * 100).toFixed(0)}%)</td>
                        <td className="py-2">{c.unique}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(profile.preprocessingRecommendations as string[])?.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-sm font-medium">Preprocessing recommendations</p>
                  <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    {(profile.preprocessingRecommendations as string[]).map((r, i) => <li key={i}>• {r}</li>)}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}
