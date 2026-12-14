import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TelegramConnectRow } from '../TelegramConnectRow';
import { WorkerProfilePage } from '../WorkerProfilePage';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }));

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;
const DEEP_LINK = 'https://t.me/HacaOpsBot?start=abc123def456ghi789jk';
const DEEP_LINK_2 = 'https://t.me/HacaOpsBot?start=second0code0for0reconnect';

/** The API with a Telegram status; link-code and disconnect change it like the server does. */
function mockTelegramApi(initial: { eligible: boolean; available: boolean; connected: boolean }, profile?: any) {
  let status = { ...initial };
  let codes = 0;
  apiFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/me/telegram' && init?.method === 'DELETE') {
      status = { ...status, connected: false };
      return Promise.resolve({ success: true, data: { connected: false } });
    }
    if (url === '/api/me/telegram') return Promise.resolve({ success: true, data: status });
    if (url === '/api/me/telegram/link-code') {
      codes += 1;
      return Promise.resolve({ success: true, data: { url: codes === 1 ? DEEP_LINK : DEEP_LINK_2, expiresAt: '2026-12-14T10:10:00.000Z' } });
    }
    if (url.includes('/overview')) return Promise.resolve({ success: true, data: { rightNow: [], nextUp: [], loadTrend: [] } });
    return Promise.resolve({ success: true, data: profile });
  });
  return { connectNow: () => (status = { ...status, connected: true }) };
}

describe('Phase TG1: Telegram row on the profile', () => {
  let tab: { opener: unknown; location: { href: string }; close: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    apiFetch.mockReset();
    tab = { opener: window, location: { href: 'about:blank' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  });
  afterEach(() => vi.restoreAllMocks());

  it('not connected: Connect Telegram opens the one-time link in a new tab, with a fallback link', async () => {
    const api = mockTelegramApi({ eligible: true, available: true, connected: false });
    render(<TelegramConnectRow />);
    expect(await screen.findByRole('heading', { name: 'Telegram' })).toBeInTheDocument();
    expect(screen.getByText(/Get a message when a step is ready/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Connect Telegram' }));
    await waitFor(() => expect(tab.location.href).toBe(DEEP_LINK));
    expect(window.open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(tab.opener).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith('/api/me/telegram/link-code', { method: 'POST' });
    const fallback = screen.getByRole('link', { name: 'Open Telegram' });
    expect(fallback).toHaveAttribute('href', DEEP_LINK);
    expect(fallback).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/works for 10 minutes/)).toBeInTheDocument();

    // Back on the tab after pressing Start in Telegram: the row reads the state again.
    api.connectNow();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByText('Connected ✓')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Telegram' })).not.toBeInTheDocument();
  });

  it('connected: "Connected ✓" with Disconnect, which unlinks', async () => {
    mockTelegramApi({ eligible: true, available: true, connected: true });
    render(<TelegramConnectRow />);
    expect(await screen.findByText('Connected ✓')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/me/telegram', { method: 'DELETE' }));
    expect(await screen.findByRole('button', { name: 'Connect Telegram' })).toBeInTheDocument();
  });

  it('a failed link request closes the blank tab and shows the error', async () => {
    apiFetch.mockImplementation((url: string) =>
      url === '/api/me/telegram/link-code'
        ? Promise.reject(new Error('Telegram is not set up yet. Ask an admin.'))
        : Promise.resolve({ success: true, data: { eligible: true, available: true, connected: false } })
    );
    render(<TelegramConnectRow />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Telegram' }));
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    expect(await screen.findByText('Telegram is not set up yet. Ask an admin.')).toBeInTheDocument();
  });

  it('connect → disconnect → Connect Telegram is back at once, and gives a new link', async () => {
    const api = mockTelegramApi({ eligible: true, available: true, connected: false });
    render(<TelegramConnectRow />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Telegram' }));
    await waitFor(() => expect(tab.location.href).toBe(DEEP_LINK));
    api.connectNow();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByText('Connected ✓')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByRole('button', { name: 'Connect Telegram' })).toBeInTheDocument();
    expect(screen.queryByText('Connected ✓')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Telegram' })).not.toBeInTheDocument();

    tab.location.href = 'about:blank';
    fireEvent.click(screen.getByRole('button', { name: 'Connect Telegram' }));
    await waitFor(() => expect(tab.location.href).toBe(DEEP_LINK_2));
    expect(screen.getByRole('link', { name: 'Open Telegram' })).toHaveAttribute('href', DEEP_LINK_2);
    expect(apiFetch.mock.calls.filter(([url]) => url === '/api/me/telegram/link-code')).toHaveLength(2);
  });

  it('hidden for other roles (eligible: false); a worker sees "not set up" when the bot is off', async () => {
    mockTelegramApi({ eligible: false, available: false, connected: false });
    const { container, unmount } = render(<TelegramConnectRow />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/me/telegram'));
    expect(container).toBeEmptyDOMElement();
    unmount();
    mockTelegramApi({ eligible: true, available: false, connected: false });
    render(<TelegramConnectRow />);
    expect(await screen.findByText("Telegram isn't set up yet. Ask an admin.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).not.toBeInTheDocument();
  });

  describe('on the profile page', () => {
    const worker = { _id: 'user-1', name: 'Test Writer One', role: 'executive', jobRole: 'Writer', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', kpis: {} };
    const lead = { _id: 'lead-1', name: 'Test Lead', role: 'creative_lead', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', kpis: {} };

    it("a worker's own profile shows the row", async () => {
      useAuth.mockReturnValue({ user: { _id: 'user-1', role: 'executive', name: 'Test Writer One' } });
      mockTelegramApi({ eligible: true, available: true, connected: false }, worker);
      render(
        <MemoryRouter initialEntries={['/profile']}>
          <Routes>
            <Route path="/profile" element={<WorkerProfilePage />} />
          </Routes>
        </MemoryRouter>
      );
      expect(await screen.findByRole('button', { name: 'Connect Telegram' })).toBeInTheDocument();
    });

    it("not shown on someone else's profile, nor on a lead's own profile", async () => {
      useAuth.mockReturnValue({ user: { _id: 'lead-1', role: 'creative_lead', name: 'Test Lead' } });
      mockTelegramApi({ eligible: true, available: true, connected: false }, worker);
      const viewing = render(
        <MemoryRouter initialEntries={['/team/user-1']}>
          <Routes>
            <Route path="/team/:id" element={<WorkerProfilePage />} />
          </Routes>
        </MemoryRouter>
      );
      expect(await screen.findByText('Test Writer One')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Telegram' })).not.toBeInTheDocument();
      expect(apiFetch.mock.calls.some(([url]) => url === '/api/me/telegram')).toBe(false);
      viewing.unmount();

      apiFetch.mockReset();
      mockTelegramApi({ eligible: false, available: false, connected: false }, lead);
      render(
        <MemoryRouter initialEntries={['/profile']}>
          <Routes>
            <Route path="/profile" element={<WorkerProfilePage />} />
          </Routes>
        </MemoryRouter>
      );
      expect(await screen.findByText('Test Lead')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Telegram' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Connect Telegram' })).not.toBeInTheDocument();
    });
  });
});
