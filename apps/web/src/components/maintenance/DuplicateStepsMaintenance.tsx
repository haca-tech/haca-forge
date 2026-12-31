/**
 * TEMPORARY (duplicate workflow steps repair, docs/PROGRESS.md). Remove after the repair and the
 * unique step index, with the API routes under /api/admin/maintenance.
 *
 * Admin Settings panel: download the duplicate steps report; load the expected-result file made
 * from it; Preview (reads only; JSON download; compares with the file, marks "different from
 * report"); Repair at most 25 rows (after a confirm); download the backup or undo the repair.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Download, Eye, Wrench, Undo2, FileJson } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { confirmDialog, toast } from '../../lib/uiFeedback';

export const MAX_REPAIR_ROWS = 25;
const BASE = '/api/admin/maintenance/duplicate-steps';

interface StepView { stepId: string; stage: string; status: string; isLocked?: boolean; owner?: string | null; work?: string; reason?: string; keptStepId?: string }
interface AfterStep { stepId: string; stage: string; status: string; isLocked: boolean }
interface PreviewRow {
  rowId: string;
  topic: string | null;
  publishDayIst?: string;
  outcome: 'repair' | 'nothing_to_repair' | 'more_than_one_copy_has_work' | 'row_not_found';
  fingerprint?: string;
  keep: StepView[];
  remove: StepView[];
  conflicts?: { stage: string; copies: { stepId: string; status: string; work: string }[] }[];
  after: AfterStep[];
  progress?: { done: number; total: number };
  report: { compared: boolean; matches: boolean | null; differences: string[] };
  differentFromReport: boolean;
}
interface Preview { generatedAt: string; summary: Record<string, number>; rows: PreviewRow[] }
interface RepairResult {
  backupId: string | null;
  summary: { rows: number; repaired: number; stepsRemoved: number; skipped: number };
  results: { rowId: string; topic: string | null; outcome: string; note?: string; progress?: { done: number; total: number } }[];
  stillPointingAtRemoved: { coll: string; id: string; what: string }[];
}
interface UndoResult { restored: number; rows: { rowId: string; topic: string | null; outcome: string; reasons: string[]; restored: number }[] }
interface IndexStatus { status: 'active' | 'not built' | 'failed'; reason: string | null }
interface ExpectedFile { fromReport?: string; items: { batch?: number; rowId: string; topic?: string; keep: unknown[]; remove: unknown[] }[] }

/** Save data as a JSON file in the browser. */
function saveJson(data: unknown, filename: string) {
  const blob = new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], { type: 'application/json' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
const today = () => new Date().toISOString().slice(0, 10);

const OUTCOME_LABEL: Record<string, string> = {
  repair: 'Will be repaired',
  nothing_to_repair: 'Nothing to repair',
  more_than_one_copy_has_work: 'Both copies have work: left for you',
  row_not_found: 'Row not found',
  repaired: 'Repaired',
  skipped_changed: 'Skipped: changed since Preview',
  skipped_busy: 'Skipped: steps being created',
  stopped_changed: 'Stopped: changed while repairing',
  stopped_claim_lost: 'Stopped: claim lost',
};
const UNDO_LABEL: Record<string, string> = {
  restored: 'Restored',
  skipped_changed: 'Skipped, nothing changed in it: it changed after the repair',
  skipped_busy: 'Skipped: steps being created',
  skipped_rule_active: 'Skipped: the one-step-per-stage rule is active',
  already_undone: 'Already undone',
  nothing_to_undo: 'Nothing to undo',
};
const stepState = (s: AfterStep) => (['Approved', 'Published'].includes(s.status) ? s.status : s.status !== 'Not Started' ? s.status : s.isLocked ? 'locked' : 'open');

export const DuplicateStepsMaintenance: React.FC = () => {
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [expected, setExpected] = useState<ExpectedFile | null>(null);
  const [fileName, setFileName] = useState('');
  const [batch, setBatch] = useState<number | 'all'>('all');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<RepairResult | null>(null);
  const [busy, setBusy] = useState<null | 'preview' | 'repair' | 'undo'>(null);
  const [undoResult, setUndoResult] = useState<UndoResult | null>(null);
  const [indexStatus, setIndexStatus] = useState<IndexStatus | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);

  const loadIndexStatus = async () => {
    try {
      const res = await apiFetch<{ data: IndexStatus }>(`${BASE}/index-status`);
      setIndexStatus(res.data);
      setIndexError(null);
    } catch (err: any) {
      setIndexError(err?.message || 'Could not read the status.');
    }
  };
  useEffect(() => {
    loadIndexStatus();
  }, []);

  const batches = useMemo(() => [...new Set((expected?.items || []).map((i) => i.batch).filter((b): b is number => typeof b === 'number'))].sort((a, b) => a - b), [expected]);
  const rowIds = useMemo(() => (expected?.items || []).filter((i) => batch === 'all' || i.batch === batch).map((i) => String(i.rowId)), [expected, batch]);
  const tooMany = rowIds.length > MAX_REPAIR_ROWS;
  const toRepair = (preview?.rows || []).filter((r) => r.outcome === 'repair');

  const downloadReport = async () => {
    setDownloadingReport(true);
    try {
      const res = await apiFetch<{ data: unknown }>(BASE);
      saveJson(res.data, `duplicate-steps-report-${today()}.json`);
      toast.success('Report downloaded.');
    } catch (err: any) {
      toast.error(err?.message || 'The report could not be downloaded. Try again.');
    } finally {
      setDownloadingReport(false);
    }
  };

  const loadFile = async (file: File | undefined) => {
    setPreview(null);
    setResult(null);
    if (!file) return;
    try {
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
      });
      const data = JSON.parse(text);
      if (!Array.isArray(data?.items) || !data.items.every((i: any) => i && typeof i.rowId === 'string')) throw new Error('bad');
      setExpected(data);
      setFileName(file.name);
      const firstBatch = data.items.find((i: any) => typeof i.batch === 'number')?.batch;
      setBatch(data.items.length > MAX_REPAIR_ROWS && typeof firstBatch === 'number' ? firstBatch : 'all');
    } catch {
      setExpected(null);
      setFileName('');
      toast.error('That file is not an expected-result file (it needs "items" with row ids).');
    }
  };

  const runPreview = async () => {
    setBusy('preview');
    setResult(null);
    setUndoResult(null);
    try {
      const res = await apiFetch<{ data: Preview }>(`${BASE}/preview`, { method: 'POST', body: JSON.stringify({ rowIds, expected }) });
      setPreview(res.data);
    } catch (err: any) {
      toast.error(err?.message || 'Preview failed. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const runRepair = async () => {
    if (!preview || !toRepair.length) return;
    const different = toRepair.filter((r) => r.differentFromReport).length;
    const ok = await confirmDialog({
      title: `Repair ${toRepair.length} row${toRepair.length === 1 ? '' : 's'}?`,
      message: `${toRepair.reduce((n, r) => n + r.remove.length, 0)} duplicate steps will be removed, as shown in the preview. A backup is saved first and the repair can be undone.${different ? ` ${different} row${different === 1 ? ' is' : 's are'} different from the report.` : ''} Rows that changed since the preview are skipped.`,
      confirmLabel: 'Repair',
      danger: true,
    });
    if (!ok) return;
    setBusy('repair');
    try {
      const fingerprints = Object.fromEntries(toRepair.map((r) => [r.rowId, r.fingerprint]));
      const res = await apiFetch<{ data: RepairResult }>(`${BASE}/repair`, { method: 'POST', body: JSON.stringify({ rowIds: toRepair.map((r) => r.rowId), fingerprints }) });
      setResult(res.data);
      setPreview(null);
      toast.success(`Repaired ${res.data.summary.repaired} of ${res.data.summary.rows} rows.`);
    } catch (err: any) {
      toast.error(err?.message || 'The repair failed. Nothing more was changed; preview again.');
    } finally {
      setBusy(null);
    }
  };

  const downloadBackup = async () => {
    if (!result?.backupId) return;
    try {
      const res = await apiFetch<{ data: unknown }>(`${BASE}/backups/${result.backupId}`);
      saveJson(res.data, `duplicate-steps-backup-${result.backupId}.json`);
    } catch (err: any) {
      toast.error(err?.message || 'The backup could not be downloaded.');
    }
  };

  const undo = async () => {
    if (!result?.backupId) return;
    const ok = await confirmDialog({ title: 'Undo this repair?', message: 'The removed steps and notices are put back and the changed steps are reverted. A row in which anything changed since the repair is skipped and left as it is.', confirmLabel: 'Undo repair', danger: true });
    if (!ok) return;
    setBusy('undo');
    try {
      const res = await apiFetch<{ data: UndoResult }>(`${BASE}/backups/${result.backupId}/restore`, { method: 'POST', body: JSON.stringify({ confirm: true }) });
      const skipped = res.data.rows.filter((r) => r.outcome === 'skipped_changed' || r.outcome === 'skipped_busy').length;
      toast.success(`Undone: ${res.data.rows.filter((r) => r.outcome === 'restored').length} row(s) restored${skipped ? `, ${skipped} skipped` : ''}.`);
      setUndoResult(res.data);
    } catch (err: any) {
      toast.error(err?.message || 'The undo failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="glass-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-ui-ink">Maintenance: duplicate steps</h2>
          <p className="text-xs text-ui-muted mt-1">Temporary. Read-only report of work with repeated steps, then preview and repair named rows.</p>
        </div>
        <button type="button" onClick={downloadReport} disabled={downloadingReport} className="ui-btn ui-btn-secondary h-11 shrink-0">
          <Download className="w-4 h-4" />
          {downloadingReport ? 'Preparing report...' : 'Download duplicate steps report'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-ui-text" aria-label="Database rule">
        <span className="font-bold">Database rule (one step per stage):</span>
        {indexStatus ? (
          <>
            <span className={`status-chip ${indexStatus.status === 'active' ? 'status-approved' : indexStatus.status === 'failed' ? 'status-changes' : 'status-waiting'}`}>
              {indexStatus.status === 'active' ? 'Active' : indexStatus.status === 'failed' ? 'Failed' : 'Not built'}
            </span>
            {indexStatus.reason && <span>{indexStatus.reason}</span>}
          </>
        ) : (
          <span className="text-ui-muted">{indexError || 'Checking...'}</span>
        )}
        <button type="button" onClick={loadIndexStatus} className="ui-btn ui-btn-secondary h-11">Check again</button>
      </div>

      <div className="border-t border-ui-line pt-4 space-y-3">
        <label className="block text-xs font-bold text-ui-text" htmlFor="expected-file">Expected result file (JSON, made from the report)</label>
        <input id="expected-file" type="file" accept="application/json,.json" onChange={(e) => loadFile(e.target.files?.[0])} className="block w-full text-xs" />
        {expected && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-ui-text">
            <span className="inline-flex items-center gap-1"><FileJson className="w-4 h-4" />{fileName}: {expected.items.length} rows{expected.fromReport ? `, report of ${expected.fromReport}` : ''}</span>
            {batches.length > 0 && (
              <label className="inline-flex items-center gap-2">
                Rows
                <select aria-label="Batch" value={String(batch)} onChange={(e) => { setBatch(e.target.value === 'all' ? 'all' : Number(e.target.value)); setPreview(null); setResult(null); }} className="ui-select min-h-[36px]">
                  <option value="all">All ({expected.items.length})</option>
                  {batches.map((b) => <option key={b} value={b}>Batch {b} ({expected.items.filter((i) => i.batch === b).length})</option>)}
                </select>
              </label>
            )}
            <span>{rowIds.length} selected</span>
          </div>
        )}
        {tooMany && <div role="alert" className="p-3 rounded-2xl status-tint status-changes text-xs font-semibold">At most {MAX_REPAIR_ROWS} rows at a time. Choose a batch.</div>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={runPreview} disabled={!expected || !rowIds.length || tooMany || busy !== null} className="ui-btn ui-btn-secondary h-11">
            <Eye className="w-4 h-4" />
            {busy === 'preview' ? 'Previewing...' : 'Preview'}
          </button>
          {preview && (
            <button type="button" onClick={() => saveJson(preview, `duplicate-steps-preview-${today()}.json`)} className="ui-btn ui-btn-secondary h-11">
              <Download className="w-4 h-4" />
              Download preview (JSON)
            </button>
          )}
          {preview && (
            <button type="button" onClick={runRepair} disabled={!toRepair.length || busy !== null} className="ui-btn ui-btn-primary h-11">
              <Wrench className="w-4 h-4" />
              {busy === 'repair' ? 'Repairing...' : `Repair ${toRepair.length} row${toRepair.length === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>

      {preview && (
        <div className="space-y-3" aria-label="Preview">
          <p className="text-xs text-ui-text">
            Preview: {preview.summary.toRepair} to repair, keep {preview.summary.keep}, remove {preview.summary.remove}; left for you {preview.summary.leftForYou}; nothing to do {preview.summary.nothingToDo};{' '}
            <strong>different from report {preview.summary.differentFromReport}</strong>.
          </p>
          {preview.rows.map((r) => (
            <div key={r.rowId} data-testid="preview-row" className="rounded-2xl border border-ui-line p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-ui-ink">{r.topic || '(row not found)'}</p>
                  <p className="text-[11px] text-ui-muted">{r.publishDayIst ? `Publish ${r.publishDayIst} · ` : ''}{r.rowId}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="status-chip status-not-started">{OUTCOME_LABEL[r.outcome] || r.outcome}</span>
                  {r.report.compared && (r.differentFromReport ? <span className="status-chip status-changes">Different from report</span> : <span className="status-chip status-approved">Matches report</span>)}
                </div>
              </div>
              {r.differentFromReport && r.report.differences.length > 0 && (
                <ul className="text-xs text-ui-text list-disc pl-5">{r.report.differences.map((d) => <li key={d}>{d}</li>)}</ul>
              )}
              {r.keep.length > 0 && (
                <div className="text-xs">
                  <p className="font-bold text-ui-text">Keep</p>
                  <ul className="pl-1">{r.keep.map((s) => <li key={s.stepId}>{s.stage} · {s.status}{s.owner ? ` · ${s.owner}` : ''} · {s.work} <span className="text-ui-muted">({s.stepId})</span></li>)}</ul>
                </div>
              )}
              {r.remove.length > 0 && (
                <div className="text-xs">
                  <p className="font-bold text-ui-text">Remove</p>
                  <ul className="pl-1">{r.remove.map((s) => <li key={s.stepId}>{s.stage} · {s.status}{s.owner ? ` · ${s.owner}` : ''} · {s.reason} <span className="text-ui-muted">({s.stepId})</span></li>)}</ul>
                </div>
              )}
              {(r.conflicts || []).map((c) => (
                <p key={c.stage} className="text-xs text-ui-text">{c.stage}: {c.copies.map((x) => `${x.status} (${x.work})`).join(' | ')}</p>
              ))}
              {r.outcome === 'repair' && r.after.length > 0 && (
                <p className="text-xs text-ui-muted">After: {r.after.map((s) => `${s.stage} ${stepState(s)}`).join(', ')}{r.progress ? `; ${r.progress.done} of ${r.progress.total} done` : ''}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {undoResult && (
        <div className="space-y-1" aria-label="Undo result">
          <p className="text-xs font-bold text-ui-text">Undo</p>
          <ul className="text-xs text-ui-text space-y-1">
            {undoResult.rows.map((r) => (
              <li key={r.rowId}>
                <strong>{r.topic || r.rowId}</strong>: {UNDO_LABEL[r.outcome] || r.outcome}{r.reasons.length ? `. ${r.reasons.join(' ')}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {result && (
        <div className="space-y-2" aria-label="Repair result">
          <p className="text-xs text-ui-text">
            Repaired {result.summary.repaired} of {result.summary.rows} rows; {result.summary.stepsRemoved} steps removed; {result.summary.skipped} skipped.{' '}
            {result.stillPointingAtRemoved.length === 0 ? 'Nothing points at a removed step.' : `${result.stillPointingAtRemoved.length} record(s) still point at a removed step.`}
          </p>
          <ul className="text-xs text-ui-text space-y-1">
            {result.results.map((r) => (
              <li key={r.rowId}>
                <strong>{r.topic || r.rowId}</strong>: {OUTCOME_LABEL[r.outcome] || r.outcome}{r.progress ? ` (${r.progress.done} of ${r.progress.total} done)` : ''}{r.note && r.outcome !== 'repaired' ? `. ${r.note}` : ''}
              </li>
            ))}
          </ul>
          {result.backupId && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={downloadBackup} className="ui-btn ui-btn-secondary h-11"><Download className="w-4 h-4" />Download backup</button>
              <button type="button" onClick={undo} disabled={busy !== null} className="ui-btn ui-btn-secondary h-11"><Undo2 className="w-4 h-4" />{busy === 'undo' ? 'Undoing...' : 'Undo this repair'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DuplicateStepsMaintenance;
