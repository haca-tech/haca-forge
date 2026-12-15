import React, { useEffect, useRef, useState } from 'react';
import { Clapperboard } from 'lucide-react';
import { OK_SHOT_CODES_ERROR, OK_SHOT_CODES_MAX, formatShortDateTime, shootDoneAtError } from '@mmp/shared';

/**
 * Shoot details (SC1): the OK shot codes and when the shoot was done, entered with a Shoot
 * submission and shown read-only to the reviewer and the later steps. Display only: the time is
 * never compared with a deadline or used to measure work.
 */

// Times are typed and shown in IST, like every other time in the app.
const IST_MS = 330 * 60000;
const toInput = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 16);
const fromInput = (v: string) => new Date(`${v}:00+05:30`);

/**
 * What was typed but not submitted yet, kept per step in this browser only. The time is the input's
 * IST value, and only when it was edited. Storage may be blocked or full: then there is no draft.
 */
interface ShootDraft {
  okShotCodes?: string;
  shootDoneAt?: string;
}
const DRAFT_SAVE_MS = 400;
const draftKey = (stepId: string) => `haca:shootDraft:${stepId}`;

function readDraft(stepId?: string | null): ShootDraft {
  if (!stepId) return {};
  try {
    const saved = JSON.parse(window.localStorage.getItem(draftKey(stepId)) || '{}');
    return {
      okShotCodes: typeof saved?.okShotCodes === 'string' ? saved.okShotCodes : undefined,
      shootDoneAt: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(saved?.shootDoneAt) ? saved.shootDoneAt : undefined,
    };
  } catch {
    return {};
  }
}

function writeDraft(stepId: string, draft: ShootDraft) {
  try {
    if (draft.okShotCodes || draft.shootDoneAt) window.localStorage.setItem(draftKey(stepId), JSON.stringify(draft));
    else window.localStorage.removeItem(draftKey(stepId));
  } catch {
    /* No draft then; the form works as usual. */
  }
}

/** Saves shortly after the last change, and at once when the form closes. */
function useDraftSaver(stepId?: string | null) {
  const pending = useRef<{ stepId: string; draft: ShootDraft } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const flush = () => {
    window.clearTimeout(timer.current);
    if (pending.current) writeDraft(pending.current.stepId, pending.current.draft);
    pending.current = null;
  };
  useEffect(() => flush, []);
  const save = (draft: ShootDraft) => {
    if (!stepId) return;
    pending.current = { stepId, draft };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, DRAFT_SAVE_MS);
  };
  const clear = () => {
    window.clearTimeout(timer.current);
    pending.current = null;
    if (stepId) writeDraft(stepId, {});
  };
  return { save, clear };
}

/**
 * The two values, their errors, and what to send. An untouched time is not sent: the API records the submit time.
 * With a step id the values survive closing the form (a draft); call clearDraft once they were submitted.
 */
export function useShootDetails(startedAt?: string | null, stepId?: string | null) {
  const [draft] = useState(() => readDraft(stepId));
  const { save, clear: clearDraft } = useDraftSaver(stepId);
  const [openedAt] = useState(() => toInput(new Date()));
  const [codes, setCodesValue] = useState(draft.okShotCodes ?? '');
  const [doneAt, setDoneAtValue] = useState(draft.shootDoneAt ?? openedAt);
  const saveValues = (nextCodes: string, nextDoneAt: string) =>
    save({ okShotCodes: nextCodes || undefined, shootDoneAt: nextDoneAt && nextDoneAt !== openedAt ? nextDoneAt : undefined });
  const setCodes = (value: string) => {
    setCodesValue(value);
    saveValues(value, doneAt);
  };
  const setDoneAt = (value: string) => {
    setDoneAtValue(value);
    saveValues(codes, value);
  };
  const changed = Boolean(doneAt) && doneAt !== openedAt;
  const codesError = codes.trim().length > OK_SHOT_CODES_MAX ? OK_SHOT_CODES_ERROR : null;
  const doneAtError = changed ? shootDoneAtError(fromInput(doneAt), startedAt) : null;
  return {
    codes,
    setCodes,
    doneAt,
    setDoneAt,
    codesError,
    doneAtError,
    startedAt,
    invalid: Boolean(codesError || doneAtError),
    codesMissing: !codes.trim(),
    clearDraft,
    payload: () => ({
      okShotCodes: codes.trim() || undefined,
      shootDoneAt: changed ? fromInput(doneAt).toISOString() : undefined,
    }),
  };
}

export const ShootDetailsFields: React.FC<{ details: ReturnType<typeof useShootDetails>; idPrefix: string }> = ({ details, idPrefix }) => {
  const { codes, setCodes, doneAt, setDoneAt, codesError, doneAtError, startedAt } = details;
  const started = startedAt && !isNaN(new Date(startedAt).getTime()) ? toInput(new Date(startedAt)) : undefined;
  return (
    <div className="space-y-4" data-testid="shoot-details-fields">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-codes`} className="block text-[13px] font-medium text-ui-muted">
          OK shot codes / camera file names
        </label>
        <textarea
          id={`${idPrefix}-codes`}
          rows={3}
          value={codes}
          onChange={(e) => setCodes(e.target.value)}
          placeholder="e.g. A001_C004, A001_C007 — one per line or comma-separated"
          aria-invalid={Boolean(codesError)}
          aria-describedby={codesError ? `${idPrefix}-codes-error` : undefined}
          className="ui-input ui-textarea w-full"
        />
        {codesError && <p id={`${idPrefix}-codes-error`} role="alert" className="text-xs text-red-700">{codesError}</p>}
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-done-at`} className="block text-[13px] font-medium text-ui-muted">
          Shoot done at
        </label>
        <input
          id={`${idPrefix}-done-at`}
          type="datetime-local"
          value={doneAt}
          min={started}
          max={toInput(new Date())}
          onChange={(e) => setDoneAt(e.target.value)}
          aria-invalid={Boolean(doneAtError)}
          aria-describedby={doneAtError ? `${idPrefix}-done-at-error` : `${idPrefix}-done-at-hint`}
          className="ui-input h-11 w-full min-w-0"
        />
        {doneAtError ? (
          <p id={`${idPrefix}-done-at-error`} role="alert" className="text-xs text-red-700">{doneAtError}</p>
        ) : (
          <p id={`${idPrefix}-done-at-hint`} className="text-xs text-ui-muted">Change it if the shoot finished earlier. Otherwise the time you submit is recorded.</p>
        )}
      </div>
    </div>
  );
};

/** Read-only; nothing for other steps or versions from before these fields existed. */
export const ShootDetailsNote: React.FC<{ okShotCodes?: string | null; shootDoneAt?: string | null; className?: string }> = ({ okShotCodes, shootDoneAt, className = '' }) => {
  if (!okShotCodes && !shootDoneAt) return null;
  return (
    <dl className={`p-3 rounded-xl bg-white/60 border border-ui-line text-[13px] space-y-1.5 ${className}`} data-testid="shoot-details-note">
      <div>
        <dt className="flex items-center gap-1.5 font-semibold text-ui-ink">
          <Clapperboard className="w-4 h-4 shrink-0" aria-hidden="true" />
          OK shot codes
        </dt>
        <dd className="text-ui-text whitespace-pre-wrap break-words max-h-32 overflow-y-auto">{okShotCodes || 'None entered'}</dd>
      </div>
      {shootDoneAt && (
        <div className="flex flex-wrap gap-x-1.5">
          <dt className="font-semibold text-ui-ink">Shoot done at</dt>
          <dd className="text-ui-text">{formatShortDateTime(shootDoneAt)}</dd>
        </div>
      )}
    </dl>
  );
};
