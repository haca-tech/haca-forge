import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BRAND } from '@mmp/shared';
import { Layout } from '../Layout';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'sm-1', name: 'Sam Manager', email: 'sam@haca.test', role: 'sm_manager' }, logout: vi.fn() }),
}));
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn().mockResolvedValue({ data: [] }) }));

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Layout>
          <div>Page body</div>
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe('Layout brand', () => {
  it('the header shows BrandLogo (compact from 640px, the mark below) and no old product name', () => {
    renderAt('/dashboard');
    const brand = screen.getByTestId('header-brand');
    expect(brand).toHaveAttribute('href', '/');
    expect(brand).toHaveAttribute('title', BRAND.fullName);
    const compact = within(brand).getByTestId('brand-logo-compact');
    expect(compact).toHaveAttribute('src', BRAND.logoCompact);
    expect(compact).toHaveAttribute('alt', BRAND.logoAlt);
    expect(compact).toHaveClass('hidden', 'sm:block');
    expect(within(brand).getByTestId('brand-logo-mark')).toHaveClass('sm:hidden');
    // 44px touch target kept.
    expect(brand).toHaveClass('min-h-[44px]', 'min-w-[44px]');
    const header = document.querySelector('header')!;
    expect(header.textContent).not.toMatch(/forge|media manager|haca marketing os/i);
    expect(header.innerHTML).not.toMatch(/haca-forge-logo/);
  });
});
