import '@testing-library/jest-dom';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from '../Layout';
import { __test } from '../../hooks/useInstallApp';
import { UA, setBrowser, resetBrowser, fireInstallPrompt } from '../../hooks/__tests__/installTestEnv';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'sm-1', name: 'Sam Manager', email: 'sam@haca.test', role: 'sm_manager' }, logout: vi.fn() }),
}));
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn().mockResolvedValue({ data: [] }) }));

const openMenu = () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Layout>
          <div>Page body</div>
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>
  );
  fireInstallPrompt();
  fireEvent.click(screen.getByRole('button', { name: 'User navigation menu' }));
};

afterEach(() => {
  __test.reset();
  resetBrowser();
});

describe('Layout: install item in the profile menu', () => {
  it('says "Install on Desktop" on a computer and "Add to Home Screen" on a phone; iPhone gets the steps', () => {
    setBrowser(UA.desktopChrome);
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Install on Desktop' })).toHaveClass('min-h-[44px]');
    cleanup();

    setBrowser(UA.iphoneSafari);
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to Home Screen' }));
    const dialog = screen.getByRole('dialog', { name: 'Add to Home Screen' });
    expect(dialog).toHaveTextContent('Tap the Share button in Safari.');
  });

  it('iPad (reports as a Mac with touch points) at 1024px: "Add to Home Screen" and the instructions', () => {
    setBrowser(UA.ipadSafari, { width: 1024 });
    openMenu();
    expect(screen.queryByRole('menuitem', { name: 'Install on Desktop' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to Home Screen' }));
    expect(screen.getByRole('dialog', { name: 'Add to Home Screen' })).toHaveTextContent('Tap the Share button in Safari.');
  });

  it('is hidden in the installed app', () => {
    setBrowser(UA.android, { standalone: true });
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByTestId('install-app-item')).not.toBeInTheDocument();
  });
});
