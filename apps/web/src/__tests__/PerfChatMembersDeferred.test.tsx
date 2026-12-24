import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Phase PERF (Batch C): the header reads the Team Chat members (for the faces) only when the
 * browser is idle (requestIdleCallback, 2 s timeout; setTimeout where it is missing) or when the
 * user reaches for the chat link, not straight after the channel list. Unread counts are unchanged.
 */

vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({ isConnected: true, on: () => () => {}, emit: vi.fn(), socket: null }),
}));
const apiFetch = vi.fn(async (url: string, _init?: unknown) => {
  if (url === '/api/chat/channels') return { channels: [{ _id: 'team', type: 'team', membersCount: 6, unreadCount: 3 }] };
  if (url === '/api/chat/channels/team') return { members: [{ userId: { _id: 'u2', name: 'Bina' } }, { userId: { _id: 'u3', name: 'Chen' } }] };
  return {};
});
vi.mock('../lib/api', () => ({ apiFetch: (url: string, init?: unknown) => apiFetch(url, init) }));

import { useHeaderChat, MEMBERS_IDLE_TIMEOUT_MS, MEMBERS_FALLBACK_MS } from '../lib/chatChannels';

const Header: React.FC = () => {
  const chat = useHeaderChat(true, 'me');
  return (
    <a href="/chat" data-testid="chat-link" onPointerEnter={chat.loadMembers} onFocus={chat.loadMembers}>
      <span data-testid="unread">{chat.unread}</span>
      <span data-testid="faces">{chat.people.map((p) => p.name).join(',')}</span>
    </a>
  );
};
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Header />
    </QueryClientProvider>
  );
const memberCalls = () => apiFetch.mock.calls.filter(([u]) => u === '/api/chat/channels/team').length;

let idle: { cb: () => void; opts?: { timeout: number } } | null;
beforeEach(() => {
  apiFetch.mockClear();
  idle = null;
  vi.stubGlobal('requestIdleCallback', (cb: () => void, opts?: { timeout: number }) => {
    idle = { cb, opts };
    return 1;
  });
  vi.stubGlobal('cancelIdleCallback', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Phase PERF: Team Chat faces load later', () => {
  it('no members request after the channel list; it goes when the browser is idle (2 s timeout)', async () => {
    show();
    await waitFor(() => expect(screen.getByTestId('unread')).toHaveTextContent('3'));
    await new Promise((r) => setTimeout(r, 50));
    expect(memberCalls()).toBe(0);
    expect(idle?.opts).toEqual({ timeout: MEMBERS_IDLE_TIMEOUT_MS });
    expect(MEMBERS_IDLE_TIMEOUT_MS).toBe(2000);
    act(() => idle?.cb());
    await waitFor(() => expect(screen.getByTestId('faces')).toHaveTextContent('Bina,Chen'));
    expect(memberCalls()).toBe(1);
    expect(screen.getByTestId('unread')).toHaveTextContent('3');
  });

  it('reaching for the chat link loads them at once', async () => {
    show();
    await waitFor(() => expect(screen.getByTestId('unread')).toHaveTextContent('3'));
    expect(memberCalls()).toBe(0);
    fireEvent.pointerEnter(screen.getByTestId('chat-link'));
    await waitFor(() => expect(memberCalls()).toBe(1));
    act(() => idle?.cb()); // idle later: no second read
    await new Promise((r) => setTimeout(r, 50));
    expect(memberCalls()).toBe(1);
  });

  it('without requestIdleCallback (Safari) a timer stands in', async () => {
    vi.unstubAllGlobals();
    const w = window as unknown as { requestIdleCallback?: unknown };
    const saved = w.requestIdleCallback;
    delete w.requestIdleCallback;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show();
    await waitFor(() => expect(screen.getByTestId('unread')).toHaveTextContent('3'));
    expect(memberCalls()).toBe(0);
    await act(async () => {
      vi.advanceTimersByTime(MEMBERS_FALLBACK_MS + 10);
    });
    await waitFor(() => expect(memberCalls()).toBe(1));
    if (saved) w.requestIdleCallback = saved;
  });
});
