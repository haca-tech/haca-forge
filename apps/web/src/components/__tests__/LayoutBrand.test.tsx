import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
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
  it('the header shows BrandLogo (the lockup from 640px, the mark below) and no old product name', () => {
    renderAt('/dashboard');
    const brand = screen.getByTestId('header-brand');
    expect(brand).toHaveAttribute('href', '/');
    expect(brand).toHaveAttribute('title', BRAND.fullName);
    const full = within(brand).getByTestId('brand-logo-full');
    expect(full).toHaveAttribute('src', BRAND.lockup);
    expect(full).toHaveAttribute('alt', BRAND.logoAlt);
    expect(full).toHaveClass('hidden', 'sm:block');
    // 20px tall (about 188 x 20); width and height reserved, so nothing shifts when the file loads.
    expect(full).toHaveAttribute('height', '20');
    expect(full).toHaveStyle({ height: '20px' });
    expect(full).toHaveAttribute('width', String(Math.round(20 * BRAND.lockupAspect)));
    expect(full).toHaveAttribute('width', '188');
    const mark = within(brand).getByTestId('brand-logo-mark');
    expect(mark).toHaveClass('sm:hidden');
    expect(mark.querySelector('img')).toHaveAttribute('src', BRAND.mark);
    // The mobile mark keeps its 24px size.
    expect(mark.querySelector('img')).toHaveAttribute('height', '24');
    // 44px touch target kept.
    expect(brand).toHaveClass('min-h-[44px]', 'min-w-[44px]');
    const header = document.querySelector('header')!;
    expect(header.textContent).not.toMatch(/forge|media manager|haca marketing os/i);
    expect(header.innerHTML).not.toMatch(/haca-forge-logo/);
  });

  it('the mobile menu keeps its 24px lockup', () => {
    renderAt('/dashboard');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    const drawerLogo = within(screen.getByTestId('mobile-nav-drawer')).getByTestId('brand-logo-full');
    expect(drawerLogo).toHaveAttribute('src', BRAND.lockup);
    expect(drawerLogo).toHaveAttribute('height', '24');
    expect(drawerLogo).toHaveStyle({ height: '24px' });
  });
});
