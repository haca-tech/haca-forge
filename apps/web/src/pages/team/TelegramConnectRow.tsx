import React, { useCallback, useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { toast } from '../../lib/uiFeedback';

interface TelegramStatus {
  eligible: boolean;
  available: boolean;
  connected: boolean;
}

/**
 * Phase TG1: the Telegram row on your own profile (workers only; the API answers eligible:false
 * for every other role, and the row is not shown). Connect opens the bot's one-time t.me link
 * (10 minutes) in a new tab; the state is read again when you come back to this tab.
 */
export const TelegramConnectRow: React.FC = () => {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [deepLink, setDeepLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: TelegramStatus }>('/api/me/telegram');
      setStatus(res?.data ?? null);
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  useEffect(() => {
    if (status?.connected) setDeepLink(null);
  }, [status?.connected]);

  // Other roles never see the row. A worker always does: Connect, Connected, or not set up.
  if (!status?.eligible) return null;
  const canConnect = status.available && !status.connected;

  const connect = async () => {
    // Opened before the request, so the browser does not treat it as a pop-up.
    const tab = window.open('about:blank', '_blank');
    setBusy(true);
    try {
      const res = await apiFetch<{ data: { url: string } }>('/api/me/telegram/link-code', { method: 'POST' });
      const url = res.data.url;
      setDeepLink(url);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      }
    } catch (err: any) {
      tab?.close();
      toast.error(err?.message || 'Could not connect Telegram. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/me/telegram', { method: 'DELETE' });
      // Shown as disconnected at once; the reload below confirms it from the server.
      setStatus((s) => (s ? { ...s, connected: false } : s));
      setDeepLink(null);
      toast.success('Telegram disconnected.');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Could not disconnect Telegram. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="telegram-row-title" className="glass-panel rounded-ui-panel p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3 min-w-0">
        <Send className="w-5 h-5 text-ui-ink shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 min-w-0">
          <h3 id="telegram-row-title" className="text-sm font-bold text-ui-ink">Telegram</h3>
          {status.connected ? (
            <p className="text-xs text-ui-text">
              <span className="font-semibold text-ui-ink">Connected ✓</span> You get step notices and can start and submit your steps from Telegram.
            </p>
          ) : status.available ? (
            <p className="text-xs text-ui-text">Get a message when a step is ready, and start or submit your steps from Telegram.</p>
          ) : (
            <p className="text-xs text-ui-text">Telegram isn't set up yet. Ask an admin.</p>
          )}
          {!status.connected && deepLink && (
            <p className="text-xs text-ui-muted">
              In Telegram, press Start to finish. The link works for 10 minutes.{' '}
              <a href={deepLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-ui-ink underline">
                Open Telegram
              </a>
            </p>
          )}
        </div>
      </div>
      {status.connected ? (
        <button type="button" onClick={disconnect} disabled={busy} className="ui-btn ui-btn-secondary h-11 self-start sm:self-center">
          Disconnect
        </button>
      ) : canConnect && (
        <button type="button" onClick={connect} disabled={busy} className="ui-btn ui-btn-primary h-11 self-start sm:self-center">
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{busy ? 'Connecting…' : 'Connect Telegram'}</span>
        </button>
      )}
    </section>
  );
};
