/**
 * The planner's working copy: rows not yet in the plan, saved as they are edited so nothing is lost
 * on reload, navigation or a dropped connection (docs/CALENDAR_PREPARATION.md).
 *
 * - Every change is written to this browser at once, and to the server about 800 ms after the last
 *   change ("Saving… / Saved").
 * - If the server cannot be reached, the copy stays in this browser ("Offline: kept on this
 *   device") and is sent again every few seconds and when the connection returns.
 * - On open, the newer of the browser copy (unsent changes) and the server copy is used.
 * - Two tabs: a save based on an older version is refused (409); the newer copy wins and this tab
 *   takes it, unless it has unsent changes, which are then saved on top.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../../../lib/api';
import type { GridCellInput } from './types';

export type WorkingOrigin = 'upload' | 'paste' | 'typed';
export interface WorkingRow {
  key: string;
  cells: GridCellInput;
  origin: WorkingOrigin;
}
interface ServerCopy {
  version: number;
  fileName: string;
  rows: WorkingRow[];
  planId: string | null;
}
export type SaveState = 'idle' | 'saving' | 'saved' | 'offline' | 'error';

const DEBOUNCE_MS = 800;
const RETRY_MS = 5000;

interface Stored {
  rows: WorkingRow[];
  baseVersion: number | null;
  pending: boolean;
  fileName: string;
  at: number;
}

const storageKey = (userId: string, calendar: string, month: string) => `haca.workingCopy.${userId || 'me'}.${calendar}.${month}`;

function readStored(key: string): Stored | null {
  try {
    const raw = window.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}
function writeStored(key: string, value: Stored | null) {
  try {
    if (value) window.localStorage?.setItem(key, JSON.stringify(value));
    else window.localStorage?.removeItem(key);
  } catch {
    /* storage full or unavailable: the server copy still has it */
  }
}

const isNetworkError = (err: unknown) => !(err instanceof ApiError) || err.statusCode === 0 || err.statusCode >= 500;

export function useWorkingCopy({ calendar, month, planId, userId, enabled }: { calendar: string; month: string; planId?: string; userId: string; enabled: boolean }) {
  const key = storageKey(userId, calendar, month);
  const [rows, setRowsState] = useState<WorkingRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [state, setState] = useState<SaveState>('idle');
  const [loaded, setLoaded] = useState(false);
  /** Raised when rows come from the server or this browser (load, upload, save-ready), not from the grid's own edits. */
  const [arrivals, setArrivals] = useState(0);
  const versionRef = useRef<number | null>(null);
  const rowsRef = useRef<WorkingRow[]>([]);
  const pendingRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const scope = useRef({ calendar, month, planId });
  scope.current = { calendar, month, planId };

  const persistLocal = useCallback(
    (next: WorkingRow[], pending: boolean, name = fileName) => {
      writeStored(key, next.length || pending ? { rows: next, baseVersion: versionRef.current, pending, fileName: name, at: Date.now() } : null);
    },
    [key, fileName]
  );

  const send = useCallback(async (): Promise<void> => {
    if (!pendingRef.current) return;
    if (inflight.current) {
      await inflight.current;
      if (!pendingRef.current) return;
    }
    const body = { ...scope.current, rows: rowsRef.current, baseVersion: versionRef.current, fileName };
    pendingRef.current = false;
    setState('saving');
    const run = (async () => {
      try {
        const res = await apiFetch<{ data: ServerCopy | null }>('/api/calendar-plans/working-copy', { method: 'PUT', body: JSON.stringify(body) });
        versionRef.current = res.data ? res.data.version : null;
        if (!pendingRef.current) persistLocal(rowsRef.current, false);
        setState(pendingRef.current ? 'saving' : 'saved');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
          // Another tab saved meanwhile: this tab's unsent rows go on top of that version.
          const theirs = (err.details as { workingCopy?: ServerCopy | null } | undefined)?.workingCopy;
          versionRef.current = theirs ? theirs.version : null;
          pendingRef.current = true;
          setTimeout(() => void send(), 0);
          return;
        }
        pendingRef.current = true;
        persistLocal(rowsRef.current, true);
        setState(isNetworkError(err) ? 'offline' : 'error');
        if (retry.current) clearTimeout(retry.current);
        retry.current = setTimeout(() => void send(), RETRY_MS);
      }
    })();
    inflight.current = run;
    await run;
    inflight.current = null;
    if (pendingRef.current && !retry.current) await send();
  }, [fileName, persistLocal]);

  /** Send now (before saving ready rows, or leaving). */
  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (retry.current) {
      clearTimeout(retry.current);
      retry.current = null;
    }
    await send();
    if (inflight.current) await inflight.current;
  }, [send]);

  /** Replace the rows (local at once, server after a short pause). */
  const setRows = useCallback(
    (next: WorkingRow[], opts: { fileName?: string } = {}) => {
      if (JSON.stringify(next) === JSON.stringify(rowsRef.current) && opts.fileName === undefined) return;
      rowsRef.current = next;
      setRowsState(next);
      if (opts.fileName !== undefined) setFileName(opts.fileName);
      pendingRef.current = true;
      persistLocal(next, true, opts.fileName ?? fileName);
      setState('saving');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void send(), DEBOUNCE_MS);
    },
    [persistLocal, send, fileName]
  );

  /** Take a copy the server returned (upload, save-ready) as the current one. */
  const adopt = useCallback(
    (copy: ServerCopy | null) => {
      versionRef.current = copy ? copy.version : null;
      rowsRef.current = copy?.rows || [];
      pendingRef.current = false;
      setRowsState(rowsRef.current);
      setFileName(copy?.fileName || '');
      persistLocal(rowsRef.current, false, copy?.fileName || '');
      setState(copy ? 'saved' : 'idle');
      setArrivals((n) => n + 1);
    },
    [persistLocal]
  );

  // Load: the server copy, unless this browser holds newer unsent changes.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setLoaded(false);
    rowsRef.current = [];
    setRowsState([]);
    versionRef.current = null;
    (async () => {
      const local = readStored(key);
      let server: ServerCopy | null = null;
      let reachable = true;
      /** The server answered (a copy, or none). Any failure (offline, signed out, a server error)
       *  is not "no copy": the copy on this device is kept and offered again. */
      let answered = false;
      try {
        const q = new URLSearchParams({ calendar, month });
        server = (await apiFetch<{ data: ServerCopy | null }>(`/api/calendar-plans/working-copy?${q.toString()}`)).data;
        answered = true;
      } catch (err) {
        reachable = !isNetworkError(err);
      }
      if (cancelled) return;
      if (local?.pending) {
        versionRef.current = server ? server.version : null;
        rowsRef.current = local.rows;
        setRowsState(local.rows);
        setFileName(local.fileName || '');
        pendingRef.current = true;
        setState(reachable ? 'saving' : 'offline');
        void send();
      } else if (server) {
        adopt(server);
      } else if (!answered && local) {
        // Could not ask the server: show this device's copy and keep it (it is sent again later).
        rowsRef.current = local.rows;
        setRowsState(local.rows);
        pendingRef.current = Boolean(local.pending);
        setState(reachable ? 'error' : 'offline');
        setArrivals((n) => n + 1);
      } else {
        writeStored(key, null);
        setState('idle');
      }
      setLoaded(true);
      setArrivals((n) => n + 1);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, calendar, month]);

  // Retry as soon as the connection returns.
  useEffect(() => {
    const onOnline = () => {
      if (pendingRef.current) void send();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [send]);

  // Leaving with changes not yet on the server: the browser asks first (they are also kept here).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!pendingRef.current && !inflight.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (retry.current) clearTimeout(retry.current);
    },
    []
  );

  const upload = useCallback(
    async (file: File) => {
      await flush();
      const form = new FormData();
      form.append('file', file);
      form.append('calendar', calendar);
      form.append('month', month);
      if (planId) form.append('planId', planId);
      const res = await apiFetch<{ data: { workingCopy: ServerCopy | null; added: number; upload?: { unusedColumns?: string[] } } }>(
        `/api/calendar-plans/working-copy/upload?${new URLSearchParams({ calendar, month }).toString()}`,
        { method: 'POST', body: form }
      );
      adopt(res.data.workingCopy);
      return res.data;
    },
    [calendar, month, planId, flush, adopt]
  );

  const saveReady = useCallback(
    async (keys: string[]) => {
      await flush();
      const res = await apiFetch<{ data: { result: unknown; workingCopy: ServerCopy | null } }>('/api/calendar-plans/working-copy/save-ready', {
        method: 'POST',
        body: JSON.stringify({ calendar, month, planId, keys }),
      });
      adopt(res.data.workingCopy);
      return res.data;
    },
    [calendar, month, planId, flush, adopt]
  );

  const discard = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    if (retry.current) clearTimeout(retry.current);
    pendingRef.current = false;
    await apiFetch(`/api/calendar-plans/working-copy?${new URLSearchParams({ calendar, month }).toString()}`, { method: 'DELETE' });
    adopt(null);
  }, [calendar, month, adopt]);

  return { rows, arrivals, setRows, fileName, state, loaded, flush, upload, saveReady, discard, hasUnsent: () => pendingRef.current || Boolean(inflight.current) };
}
