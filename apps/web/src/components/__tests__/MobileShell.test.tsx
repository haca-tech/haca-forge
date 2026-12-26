import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from '../Layout';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'sm-1', name: 'Sam Manager', email: 'sam@haca.test', role: 'sm_manager' },
    logout: vi.fn(),
  }),
}));
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn().mockResolvedValue({ data: [] }) }));

const renderShell = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Layout>
          <div>Page content</div>
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>
  );

const openDrawer = () => fireEvent.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
const drawer = () => screen.queryByTestId('mobile-nav-drawer');

afterEach(() => {
  document.body.style.overflow = '';
});

describe('Mobile navigation drawer', () => {
  it('opens as a dialog over a backdrop and locks the page scroll', () => {
    renderShell();
    expect(drawer()).toBeNull();
    openDrawer();
    expect(drawer()).toHaveAttribute('role', 'dialog');
    expect(drawer()).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('mobile-nav-backdrop')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('is outside the header (a transformed header would trap a fixed drawer)', () => {
    renderShell();
    openDrawer();
    expect(drawer()!.closest('header')).toBeNull();
  });

  it('closes on the backdrop, the close button, Escape and navigation, and restores the page scroll', () => {
    renderShell();
    openDrawer();
    fireEvent.click(screen.getByTestId('mobile-nav-backdrop'));
    expect(drawer()).toBeNull();
    expect(document.body.style.overflow).toBe('');

    openDrawer();
    fireEvent.click(screen.getByRole('button', { name: 'Close navigation menu' }));
    expect(drawer()).toBeNull();

    openDrawer();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(drawer()).toBeNull();

    openDrawer();
    const link = drawer()!.querySelector('a[href="/calendar"]') as HTMLAnchorElement;
    fireEvent.click(link);
    expect(drawer()).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });

  it('slides in, then slides out before it leaves the page (inert while it does)', async () => {
    renderShell();
    openDrawer();
    expect(drawer()).toHaveClass('mobile-drawer');
    expect(drawer()).toHaveAttribute('data-state', 'open');
    fireEvent.click(screen.getByRole('button', { name: 'Close navigation menu' }));
    // Gone as a dialog at once; the sliding-out copy takes no focus, clicks or screen-reader time.
    expect(drawer()).toBeNull();
    const closing = screen.getByTestId('mobile-nav-drawer-closing');
    expect(closing).toHaveAttribute('data-state', 'closed');
    expect(closing).toHaveAttribute('aria-hidden', 'true');
    expect(closing).toHaveAttribute('inert');
    expect(closing).not.toHaveAttribute('role');
    await waitFor(() => expect(screen.queryByTestId('mobile-nav-drawer-closing')).toBeNull());
  });

  it('header buttons are 44px touch targets', () => {
    renderShell();
    expect(screen.getByRole('button', { name: 'Toggle navigation menu' }).className).toMatch(/\bw-11 h-11\b/);
    expect(screen.getByRole('button', { name: 'Search' }).className).toMatch(/\bw-11 h-11\b/);
  });
});

describe('Mobile CSS foundation', () => {
  const web = path.resolve(__dirname, '../../..');
  const css = fs.readFileSync(path.join(web, 'src/index.css'), 'utf8');
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');

  it('the viewport covers the notch and never blocks pinch-zoom', () => {
    expect(html).toMatch(/name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
    expect(html).not.toMatch(/maximum-scale|user-scalable/);
  });

  it('form fields are 16px below 768px (no iPhone zoom on focus)', () => {
    expect(css).toMatch(/@media \(max-width: 767px\) \{\s*\/\*[^*]*\*\/\s*input:not\(\[type='checkbox'\]\)[\s\S]*?font-size: 16px !important;/);
  });

  it('dialogs become full-screen sheets on phones with a sticky action row', () => {
    expect(css).toMatch(/\.fixed\.inset-0\.ui-scrim\.justify-center > :not\(\.absolute\) \{[\s\S]*?height: 100dvh;/);
    expect(css).toMatch(/:last-child:has\(> button ~ button\) \{\s*position: sticky;\s*bottom: 0;/);
  });

  it('full-height layouts use dvh, and the safe areas are padded', () => {
    expect(css).toMatch(/@supports \(height: 100dvh\) \{\s*\.h-screen \{\s*height: 100dvh;/);
    expect(css).toMatch(/env\(safe-area-inset-bottom\)/);
    expect(css).toMatch(/header\.shell-scope \{\s*padding-top: env\(safe-area-inset-top\);/);
  });

  it('tab bars scroll inside themselves on phones', () => {
    expect(css).toMatch(/\[role='tablist'\],\s*\.ui-tabs \{\s*max-width: 100%;\s*overflow-x: auto;/);
  });
});
