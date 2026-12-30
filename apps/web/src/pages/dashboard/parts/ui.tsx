import React from 'react';

/** Small building blocks of the dashboard's Planned work section: loading, empty and error states. */

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const Skeleton: React.FC<{ rows?: number; testId?: string }> = ({ rows = 2, testId }) => (
  <div role="status" aria-busy="true" aria-label="Loading" data-testid={testId} className="space-y-2.5 py-1">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="space-y-2">
        <div className="h-3.5 w-4/5 rounded-ds-tag bg-ui-inset motion-safe:animate-pulse" />
        <div className="h-3 w-1/2 rounded-ds-tag bg-ui-inset motion-safe:animate-pulse" />
      </div>
    ))}
  </div>
);

export const EmptyState: React.FC<{ title: string; text?: string; testId?: string; action?: React.ReactNode }> = ({ title, text, testId, action }) => (
  <div data-testid={testId} className="py-1">
    <p className="m-0 font-semibold">{title}</p>
    {text && <p className="mt-1 mb-0 text-ds-muted">{text}</p>}
    {action}
  </div>
);

export const ErrorState: React.FC<{ title: string; onRetry: () => void; testId?: string }> = ({ title, onRetry, testId }) => (
  <div role="alert" data-testid={testId} className="py-1">
    <p className="m-0 font-semibold">{title}</p>
    <p className="mt-1 mb-3 text-ds-muted">Check your connection, then try again.</p>
    <button type="button" onClick={onRetry} className="ui-btn ui-btn-primary" data-testid={testId ? `${testId}-retry` : undefined}>
      Try again
    </button>
  </div>
);
