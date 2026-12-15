import React, { useEffect, useRef, useState } from 'react';
import { Globe, Plus, Send, Trash2, X } from 'lucide-react';
import {
  DELAY_NOTE_MIN,
  DELAY_REASONS,
  DRIVE_LINK_ERROR,
  DRIVE_LINK_HINT,
  LIVE_URL_ERROR,
  MAX_SUBMIT_LINKS,
  isWebLink,
  embedPreviewText,
  livePostUrlError,
  stepHasShootDetails,
  stepAllowsManyLinks,
  stepRequiresLink,
} from '@mmp/shared';
import { submitButtonLabel } from '../lib/stepLinks';
import { apiFetch } from '../lib/api';
import { useDialogFocus } from '../lib/useDialogFocus';
import { ShootDetailsFields, useShootDetails } from './ShootDetails';
import { useSubmitConfirm } from './SubmitConfirm';

/** GET /api/work/:id/delay-context: is a submission now late (IST days), and why it may be. */
export interface DelayContext {
  late: boolean;
  daysLate: number;
  /** The previous step's delay, or { kind: 'arrived_late', daysLate }: the step reached its owner late. */
  upstream?: { kind?: 'arrived_late'; stageKey?: string; ownerName?: string; daysLate: number } | null;
  lastReason?: { category: string; note: string } | null;
}

const UPSTREAM_REASON = 'Delayed by previous step';
const plural = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
const firstNameOf = (name?: string) => (name || '').trim().split(/\s+/)[0] || '';

export interface StepSubmitTarget {
  _id: string;
  title?: string;
  stageKey?: string | null;
  publishedUrl?: string;
  status?: string;
  startedAt?: string | null;
}

interface StepSubmitDialogProps {
  step: StepSubmitTarget;
  /** True when this is a rework being sent again. */
  resubmit?: boolean;
  onClose: () => void;
  /** Called after the step was submitted or marked posted. */
  onDone: () => void | Promise<void>;
}

/**
 * The one submit dialog, used on My Work and Work Detail by the step owner.
 * - Script, Content: one https link (Google Drive, Docs, Zoho, ...).
 * - Shoot, Edit: one https link, optional ("Shoot done – Submit": the approver verifies in person).
 * - Design: optional, one or more https links (one per slide or file).
 * - Post: the live post link only, then the step is marked posted.
 * Shoot also asks for the OK shot codes and the shoot done time. Nothing is sent until the
 * submit confirmation is accepted.
 */
export const StepSubmitDialog: React.FC<StepSubmitDialogProps> = ({ step, resubmit = false, onClose, onDone }) => {
  const isPost = step.stageKey === 'Post';
  const many = stepAllowsManyLinks(step.stageKey);
  // Shoot, Edit, Design: the link is optional (verified in person by the approver).
  const optional = !isPost && !stepRequiresLink(step.stageKey);
  // Shoot details: once the step has been started (the dialog opens only then).
  const hasShootDetails = stepHasShootDetails(step.stageKey) && step.status !== 'Not Started';
  const shoot = useShootDetails(step.startedAt, hasShootDetails ? step._id : null);
  const { askSubmit, submitConfirm } = useSubmitConfirm();
  const [links, setLinks] = useState<string[]>([isPost ? step.publishedUrl || '' : '']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true, onClose);

  // Late (IST days after the deadline): a delay reason is required. Not late: nothing changes.
  const [delay, setDelay] = useState<DelayContext | null>(null);
  const [delayCategory, setDelayCategory] = useState('');
  const [delayNote, setDelayNote] = useState('');
  const prefill = (ctx: DelayContext) => {
    // A resubmit starts from the last reason given; an upstream delay pre-selects its category.
    if (ctx.lastReason?.category) {
      setDelayCategory(ctx.lastReason.category);
      setDelayNote(ctx.lastReason.note || '');
    } else if (ctx.upstream) setDelayCategory(UPSTREAM_REASON);
  };
  useEffect(() => {
    let live = true;
    apiFetch<{ data: DelayContext }>(`/api/work/${step._id}/delay-context`)
      .then((res) => {
        if (!live || !res?.data) return;
        setDelay(res.data);
        if (res.data.late) prefill(res.data);
      })
      .catch(() => {
        /* The API still checks on submit; its answer opens this section then. */
      });
    return () => {
      live = false;
    };
  }, [step._id]);
  const isLate = Boolean(delay?.late);
  const delayError = !isLate
    ? null
    : !delayCategory
      ? 'Choose a delay reason.'
      : delayNote.trim().length < DELAY_NOTE_MIN
        ? `Write at least ${DELAY_NOTE_MIN} characters about the delay.`
        : null;

  const linkError = (value: string): string | null => {
    const v = value.trim();
    if (!v) return isPost ? LIVE_URL_ERROR : optional ? null : 'Enter a link.';
    if (isPost) return livePostUrlError(v);
    return isWebLink(v) ? null : DRIVE_LINK_ERROR;
  };
  const filled = links.map((l) => l.trim()).filter(Boolean);
  // An empty extra row on a Design step is ignored; the first row is always needed.
  const rowsToCheck = links.filter((l, i) => i === 0 || l.trim());
  const invalid = rowsToCheck.some((l) => linkError(l));

  const setLink = (i: number, value: string) => setLinks((prev) => prev.map((l, idx) => (idx === i ? value : l)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    setError(null);
    if (invalid || delayError || (hasShootDetails && shoot.invalid)) return;
    askSubmit({
      stageKey: step.stageKey,
      title: step.title,
      linkMissing: filled.length === 0,
      codesMissing: hasShootDetails && shoot.codesMissing,
      onAddLink: () => document.getElementById('step-submit-link-0')?.focus(),
      run: send,
    });
  };

  const send = async () => {
    setBusy(true);
    const delayReason = isLate ? { category: delayCategory, note: delayNote.trim() } : undefined;
    try {
      if (isPost) {
        await apiFetch(`/api/work/${step._id}/transition`, {
          method: 'POST',
          body: JSON.stringify({ toStatus: 'Published', publishedUrl: filled[0], delayReason }),
        });
      } else {
        await apiFetch(`/api/work/${step._id}/submit-link`, {
          method: 'POST',
          body: JSON.stringify({ links: filled, note: note.trim() || undefined, delayReason, ...(hasShootDetails ? shoot.payload() : {}) }),
        });
        if (hasShootDetails) shoot.clearDraft();
      }
      await onDone();
    } catch (err: any) {
      // The day turned while the dialog was open: ask for the reason now.
      if (err?.code === 'DELAY_REASON_REQUIRED' && !isLate) {
        const ctx: DelayContext = { ...(delay || { upstream: null, lastReason: null }), late: true, daysLate: Number(err.details?.daysLate) || 1 };
        setDelay(ctx);
        prefill(ctx);
      }
      setError(err?.message || (isPost ? 'Could not mark this as posted.' : 'Could not submit this step.'));
    } finally {
      setBusy(false);
    }
  };

  const title = isPost ? 'Mark as posted' : optional ? `${step.stageKey} done` : resubmit ? 'Resubmit link' : 'Submit link';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 ui-scrim">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="step-submit-title"
        data-testid="step-submit-dialog"
        className="glass-modal w-full max-w-lg max-h-[92vh] overflow-y-auto p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3 border-b border-ui-line pb-3">
          <div className="flex items-center gap-2 min-w-0">
            {isPost ? <Globe className="w-5 h-5 text-ui-ink shrink-0" aria-hidden="true" /> : <Send className="w-5 h-5 text-ui-ink shrink-0" aria-hidden="true" />}
            <div className="min-w-0">
              <h3 id="step-submit-title" className="text-base font-bold text-ui-ink">
                {title}
              </h3>
              {step.title && <p className="text-xs text-ui-muted truncate">{step.stageKey ? `${step.stageKey}: ` : ''}{step.title}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="ui-icon-btn shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="space-y-3">
            {links.map((value, i) => {
              const id = `step-submit-link-${i}`;
              const rowError = showErrors && (i === 0 || value.trim()) ? linkError(value) : null;
              const label = `${isPost ? 'Live post link' : many ? `Link ${i + 1}` : 'Link'}${optional ? ' (optional)' : ''}`;
              return (
                <div key={i} className="space-y-1.5">
                  <label htmlFor={id} className="block text-[13px] font-medium text-ui-muted">
                    {label}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id={id}
                      type="url"
                      inputMode="url"
                      value={value}
                      onChange={(e) => setLink(i, e.target.value)}
                      placeholder={isPost ? 'https://www.instagram.com/reel/...' : 'https://drive.google.com/... or any https link'}
                      aria-invalid={Boolean(rowError)}
                      aria-describedby={rowError ? `${id}-error` : 'step-submit-hint'}
                      className="ui-input w-full min-w-0"
                    />
                    {many && links.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLinks((prev) => prev.filter((_, idx) => idx !== i))}
                        aria-label={`Remove link ${i + 1}`}
                        className="ui-icon-btn shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {rowError && (
                    <p id={`${id}-error`} role="alert" className="text-xs text-red-700">
                      {rowError}
                    </p>
                  )}
                  {/* Published page: say whether the post will embed, once the link is valid. */}
                  {isPost && !rowError && !livePostUrlError(value) && (
                    <p data-testid="embed-preview" aria-live="polite" className="text-xs text-ui-muted">
                      {embedPreviewText(value.trim())}
                    </p>
                  )}
                </div>
              );
            })}
            {many && links.length < MAX_SUBMIT_LINKS && (
              <button type="button" onClick={() => setLinks((prev) => [...prev, ''])} className="ui-btn ui-btn-secondary h-11 gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                Add another link
              </button>
            )}
            <p id="step-submit-hint" className="text-xs text-ui-muted">
              {isPost
                ? 'Paste the link of the published post. It must start with https://'
                : optional
                  ? `No link to share? Leave it empty: the approver checks the work with you in person.${many ? ' Or add one link per slide or file.' : ''} ${DRIVE_LINK_HINT}`
                  : `${many ? 'One link per slide or file. ' : ''}${DRIVE_LINK_HINT}`}
            </p>
          </div>

          {hasShootDetails && <ShootDetailsFields details={shoot} idPrefix="step-submit-shoot" />}

          {!isPost && (
            <div>
              <label htmlFor="step-submit-note" className="block text-[13px] font-medium text-ui-muted mb-1.5">
                Note to the reviewer (optional)
              </label>
              <textarea
                id="step-submit-note"
                rows={3}
                maxLength={5000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="ui-input ui-textarea w-full"
              />
            </div>
          )}

          {isLate && delay && (
            <fieldset className="space-y-3 p-3 rounded-xl border border-ui-line bg-white/60" data-testid="delay-reason-section">
              <legend className="px-1 text-[13px] font-semibold text-ui-ink">Delay reason</legend>
              <p className="text-[13px] text-ui-ink" data-testid="delay-late-line">
                You're submitting {plural(delay.daysLate || 1)} after the deadline.
              </p>
              {delay.upstream && (
                <p className="text-[13px] text-ui-text" data-testid="delay-upstream-line">
                  {delay.upstream.kind === 'arrived_late' ? (
                    <>This step reached you {plural(delay.upstream.daysLate)} after its deadline.</>
                  ) : (
                    <>
                      Previous step ({delay.upstream.stageKey}
                      {delay.upstream.ownerName ? `, ${firstNameOf(delay.upstream.ownerName)}` : ''}) was approved {plural(delay.upstream.daysLate)} late.
                    </>
                  )}
                </p>
              )}
              <div>
                <label htmlFor="step-delay-category" className="block text-[13px] font-medium text-ui-muted mb-1.5">
                  Reason
                </label>
                <select
                  id="step-delay-category"
                  value={delayCategory}
                  onChange={(e) => setDelayCategory(e.target.value)}
                  required
                  aria-invalid={showErrors && !delayCategory}
                  className="ui-input w-full"
                >
                  <option value="">Choose a reason</option>
                  {DELAY_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="step-delay-note" className="block text-[13px] font-medium text-ui-muted mb-1.5">
                  What happened (at least {DELAY_NOTE_MIN} characters)
                </label>
                <textarea
                  id="step-delay-note"
                  rows={3}
                  maxLength={2000}
                  required
                  value={delayNote}
                  onChange={(e) => setDelayNote(e.target.value)}
                  aria-invalid={showErrors && Boolean(delayError)}
                  aria-describedby={showErrors && delayError ? 'step-delay-error' : undefined}
                  className="ui-input ui-textarea w-full"
                />
              </div>
              {showErrors && delayError && (
                <p id="step-delay-error" role="alert" className="text-xs text-red-700">
                  {delayError}
                </p>
              )}
            </fieldset>
          )}

          {error && (
            <p role="alert" data-testid="step-submit-error" className="p-3 rounded-xl status-tint status-changes text-xs font-semibold">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="ui-btn ui-btn-secondary h-11">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="ui-btn ui-btn-primary h-11 gap-1.5">
              {busy ? 'Sending...' : isPost ? 'Mark as posted' : optional ? submitButtonLabel(step.stageKey) : resubmit ? 'Resubmit' : 'Submit for approval'}
            </button>
          </div>
        </form>
      </div>
      {submitConfirm}
    </div>
  );
};
