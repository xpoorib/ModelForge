'use client';

import { ButtonHTMLAttributes, ReactNode, useEffect } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: Parameters<typeof twMerge>) {
  return twMerge(clsx(inputs));
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({ variant = 'primary', className, children, ...props }: ButtonProps) {
  const variants: Record<Variant, string> = {
    primary: 'btn-primary',
    secondary: 'btn-secondary',
    danger: 'btn-danger',
    ghost: 'btn bg-transparent text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
  };
  return (
    <button className={cn(variants[variant], className)} {...props}>
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('card p-6', className)}>{children}</div>;
}

export function Badge({ tone = 'slate', children, className }: { tone?: 'slate' | 'green' | 'red' | 'blue' | 'amber'; children: ReactNode; className?: string }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
    blue: 'bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300',
    amber: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  };
  return <span className={cn('badge', tones[tone], className)}>{children}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn('animate-spin h-5 w-5 text-brand-500', className)} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-12 text-center dark:border-slate-700">
      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg animate-fade-in rounded-xl bg-white p-6 shadow-xl dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type ToastTone = 'success' | 'error' | 'info';
export function Toast({ tone, message, onClose }: { tone: ToastTone; message: string; onClose: () => void }) {
  const tones: Record<ToastTone, string> = {
    success: 'bg-emerald-600',
    error: 'bg-red-600',
    info: 'bg-brand-600',
  };
  return (
    <div className="fixed bottom-4 right-4 z-50 animate-slide-in rounded-lg px-4 py-3 text-sm text-white shadow-lg">
      <div className={cn('flex items-center gap-2', tones[tone])}>
        <span className="flex-1">{message}</span>
        <button onClick={onClose} aria-label="Dismiss" className="opacity-80 hover:opacity-100">✕</button>
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { tone: 'slate' | 'green' | 'red' | 'blue' | 'amber'; label: string }> = {
    ACTIVE: { tone: 'green', label: 'Active' },
    SUCCEEDED: { tone: 'green', label: 'Succeeded' },
    HEALTHY: { tone: 'green', label: 'Healthy' },
    APPROVED: { tone: 'green', label: 'Approved' },
    DEPLOYED: { tone: 'blue', label: 'Deployed' },
    RUNNING: { tone: 'blue', label: 'Running' },
    PENDING: { tone: 'amber', label: 'Pending' },
    QUEUED: { tone: 'amber', label: 'Queued' },
    DEPLOYING: { tone: 'amber', label: 'Deploying' },
    PROFILING: { tone: 'amber', label: 'Profiling' },
    PLANNING: { tone: 'amber', label: 'Planning' },
    EVALUATED: { tone: 'blue', label: 'Evaluated' },
    READY: { tone: 'blue', label: 'Ready' },
    FAILED: { tone: 'red', label: 'Failed' },
    UNHEALTHY: { tone: 'red', label: 'Unhealthy' },
    CANCELLED: { tone: 'red', label: 'Cancelled' },
    ROLLED_BACK: { tone: 'amber', label: 'Rolled Back' },
    INACTIVE: { tone: 'slate', label: 'Inactive' },
    DRAFT: { tone: 'slate', label: 'Draft' },
  };
  const entry = map[status] || { tone: 'slate' as const, label: status };
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}
