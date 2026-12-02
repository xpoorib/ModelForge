/**
 * Helpers for mapping PostgreSQL rows (snake_case, JSONB text) to the
 * camelCase domain shapes used across the API.
 */

const JSON_FIELDS: Record<string, string[]> = {
  datasets: ['schema_json'],
  build_requests: ['constraints'],
  model_plans: [
    'features_json',
    'preprocessing_json',
    'model_candidates_json',
    'evaluation_metrics_json',
    'deployment_json',
  ],
  training_jobs: ['logs_json', 'metrics_json'],
  model_versions: [
    'metrics_json',
    'feature_importance_json',
    'hyperparameters_json',
    'model_card_json',
  ],
  audit_logs: ['metadata_json'],
};

export function snakeToCamel(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Convert a single DB row to camelCase, parsing JSONB string fields. */
export function mapRow<T = Record<string, unknown>>(
  row: Record<string, unknown>,
  table?: string,
): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const camel = snakeToCamel(k);
    let val = v;
    if (table && JSON_FIELDS[table]?.includes(k) && typeof v === 'string') {
      try {
        val = JSON.parse(v);
      } catch {
        val = v;
      }
    }
    out[camel] = val;
  }
  return out as T;
}

export function mapRows<T = Record<string, unknown>>(
  rows: Record<string, unknown>[],
  table?: string,
): T[] {
  return rows.map((r) => mapRow(r, table));
}
