// Test-only (Phase PERF): screens now read data through React Query, so every render() gets its own
// fresh QueryClientProvider (no retries, nothing shared between renders or tests). A test's own
// wrapper or provider still applies inside it, and the innermost provider wins.
import React from 'react';
import { vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@testing-library/react', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@testing-library/react')>();
  const render: typeof mod.render = ((ui: React.ReactElement, options: any = {}) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const Outer = options.wrapper;
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{Outer ? <Outer>{children}</Outer> : children}</QueryClientProvider>
    );
    return mod.render(ui, { ...options, wrapper });
  }) as any;
  return { ...mod, render };
});
