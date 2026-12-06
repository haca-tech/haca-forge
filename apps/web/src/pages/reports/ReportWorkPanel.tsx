import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Ban, CheckCircle2, Circle, CircleDot, Clock, ExternalLink, Lock, PauseCircle, RotateCcw, SkipForward, X } from 'lucide-react';
import { formatShortDate, type ReportStatusBucket, type ReportWorkDetail, type ReportTimelineStep, type StuckAt } from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { useAccess } from '../../lib/access';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { statusClass, statusTone, type StatusTone } from '../../lib/statusTone';
import { StepRework } from './reworkKit';

/**
 * Work detail panel (R3): where a work is stuck, why, who, and the root cause, from
 * GET /api/reports/v2/works/:id as is. Names only; delay reasons only as the API returns them
 * (it hides other people's reasons from own-scope viewers).
 */

/** Each status bucket in the shared status colours (index.css tones; the donut uses the same dots). */
export const BUCKET_TONE: Record<ReportStatusBucket, StatusTone> = {
  completed_on_time: 'approved',
  completed_late: 'changes',
  overdue: 'blocked',
  waiting_approval: 'waiting',
  in_progress: 'in-progress',
  not_started: 'not-started',
  awaiting_plan_approval: 'locked',
};
export type WorkDetailData = ReportWorkDetail & { plan: { submittedAt: string | null; approvedAt: string | null } | null };

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const date = (key: string | null | undefined) => (key ? formatShortDate(key) : '');
const names = (list: string[] | undefined) => (list && list.length ? list.join(', ') : '');

/** The permissions the work page's API accepts (GET /api/work/:id). */
const OPEN_WORK = ['work.view_all', 'work.update.own', 'work.request'];

/** One line: where the work stands now. */
export function statusLine(d: WorkDetailData): string {
  const w = d.work;
  if (!w) return '';
  if (w.bucket === 'completed_on_time') return 'Completed on time';
  if (w.bucket === 'completed_late') return `Completed ${days(w.daysLate)} late`;
  if (w.bucket === 'awaiting_plan_approval') return 'Waiting for plan approval';
  const s: StuckAt | null = d.stuckAt;
  const overdue = w.bucket === 'overdue' && w.daysOverdue > 0 ? `Overdue ${days(w.daysOverdue)} — ` : '';
  if (!s) return w.bucket === 'not_started' ? 'Not started, on track' : 'In progress, on track';
  const owner = s.ownerName || 'Unassigned';
  const reason = s.reason ? `: ${s.reason}` : '';
  switch (s.state) {
    case 'not_started_overdue':
      return `${overdue}stuck at ${s.stageKey} (${owner}, not started)`;
    case 'in_progress_overdue':
      return `${overdue}stuck at ${s.stageKey} (${owner}, in progress)`;
    case 'waiting_approval':
      return `${overdue}${overdue ? 'w' : 'W'}aiting ${days(s.days)} for approval of ${s.stageKey}${names(s.approverNames) ? ` (${names(s.approverNames)})` : ''}`;
    case 'changes_requested':
      return `${overdue}${overdue ? 'c' : 'C'}hanges requested at ${s.stageKey} (${owner})`;
    case 'blocked':
      return `${overdue}${overdue ? 'b' : 'B'}locked ${days(s.days)} at ${s.stageKey} (${owner})${reason}`;
    case 'paused':
      return `${overdue}${overdue ? 'p' : 'P'}aused ${days(s.days)} at ${s.stageKey} (${owner})${reason}`;
    case 'locked':
      return `${overdue}${overdue ? 'l' : 'L'}ocked at ${s.stageKey} (${owner}), waiting for the step before`;
    default:
      return `${overdue}${s.stageKey} (${owner})`;
  }
}

function StepIcon({ step }: { step: ReportTimelineStep }) {
  const cls = 'w-4 h-4';
  if (step.isSkipped) return <SkipForward className={cls} aria-hidden="true" />;
  if (step.isLocked) return <Lock className={cls} aria-hidden="true" />;
  if (step.blocker && step.status === 'Blocked') return <Ban className={cls} aria-hidden="true" />;
  if (step.pause) return <PauseCircle className={cls} aria-hidden="true" />;
  if (step.approvalWait?.waiting) return <Clock className={cls} aria-hidden="true" />;
  switch (step.status) {
    case 'Approved':
    case 'Published':
      return <CheckCircle2 className={cls} aria-hidden="true" />;
    case 'Pending':
      return <Clock className={cls} aria-hidden="true" />;
    case 'Feedback':
      return <RotateCcw className={cls} aria-hidden="true" />;
    case 'In Progress':
      return <CircleDot className={cls} aria-hidden="true" />;
    default:
      return <Circle className={cls} aria-hidden="true" />;
  }
}

const STATUS_TEXT: Record<string, string> = {
  'Not Started': 'Not started',
  'In Progress': 'In progress',
  Pending: 'Waiting for approval',
  Feedback: 'Changes requested',
  Approved: 'Approved',
  Blocked: 'Blocked',
  Published: 'Posted',
};

export function TimelineStep({ step, last }: { step: ReportTimelineStep; last: boolean }) {
  // Waiting by its latest version (the API's approvalWait), even when the raw status still says Feedback.
  const waitingNow = Boolean(step.approvalWait?.waiting) && !step.isSkipped && !step.isLocked;
  const tone = step.isSkipped ? 'locked' : waitingNow ? 'waiting' : statusTone(step.status, step.isLocked);
  const label = step.isSkipped ? 'Skipped' : step.isLocked ? 'Locked' : waitingNow ? 'Waiting for approval' : STATUS_TEXT[step.status] || step.status;
  const dates = [
    step.unlocked && `Reached ${date(step.unlocked)}`,
    step.started && `Started ${date(step.started)}`,
    step.submitted && `Submitted ${date(step.submitted)}`,
    step.latestSubmitted && step.latestSubmitted !== step.submitted && `Resubmitted ${date(step.latestSubmitted)}`,
    step.approved && `Approved ${date(step.approved)}`,
    step.posted && `Posted ${date(step.posted)}`,
  ].filter(Boolean) as string[];
  const wait = step.approvalWait;
  return (
    <li className={`relative flex gap-3 ${step.isSkipped ? 'opacity-55' : ''}`} data-testid={`step-${step.stageKey}`}>
      <div className="flex flex-col items-center shrink-0">
        <span className={`status-chip ${statusClass(tone)} w-8 h-8 p-0 justify-center`}>
          <StepIcon step={step} />
        </span>
        {!last && <span className="w-px flex-1 bg-ui-line mt-1" aria-hidden="true" />}
      </div>
      <div className="min-w-0 flex-1 pb-5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`font-semibold text-sm text-ui-ink ${step.isSkipped ? 'line-through' : ''}`}>{step.stageKey}</span>
          <span className={`status-chip ${statusClass(tone)} text-[11px] font-medium`} data-testid="step-state">
            {label}
          </span>
          {!step.isSkipped && step.daysLate > 0 && (
            <span className="status-chip status-changes text-[11px] font-semibold" data-testid="step-late">
              {days(step.daysLate)} late
            </span>
          )}
          {!step.isSkipped && step.daysOverdue > 0 && (
            <span className="status-chip status-blocked text-[11px] font-semibold" data-testid="step-overdue">
              {days(step.daysOverdue)} overdue
            </span>
          )}
        </div>
        {!step.isSkipped && (
          <>
            <p className="text-xs text-ui-muted mt-1 break-words">
              {step.ownerName || 'Unassigned'}
              {step.due && ` · Due ${date(step.due)}`}
            </p>
            {dates.length > 0 && <p className="text-xs text-ui-text mt-0.5 break-words">{dates.join(' · ')}</p>}
            {wait && (
              <p className="text-xs text-ui-text mt-1 break-words" data-testid="step-wait">
                {wait.waiting
                  ? `Waiting ${days(wait.days)} for approval${names(wait.approverNames) ? ` (${names(wait.approverNames)})` : ''}`
                  : wait.days > 0
                    ? `Approved after ${days(wait.days)} waiting${wait.approverName ? ` (${wait.approverName})` : ''}`
                    : `Approved the same day${wait.approverName ? ` (${wait.approverName})` : ''}`}
              </p>
            )}
            {step.delayReason && (
              <p className="text-xs mt-1 break-words" data-testid="step-reason">
                <span className="font-semibold text-ui-ink">Delay reason: {step.delayReason.category}</span>
                {step.delayReason.note && <span className="text-ui-muted"> — “{step.delayReason.note}”</span>}
              </p>
            )}
            {step.causedBy && (
              <p className="text-xs text-ui-ink mt-1 break-words" data-testid="step-caused">
                {step.causedBy}
              </p>
            )}
            {step.blocker && (
              <p className="text-xs text-ui-ink mt-1 break-words" data-testid="step-blocker">
                Blocked{step.blocker.since ? ` since ${date(step.blocker.since)}` : ''}
                {step.blocker.reason ? `: ${step.blocker.reason}` : ''}
              </p>
            )}
            {step.pause && (
              <p className="text-xs text-ui-ink mt-1 break-words" data-testid="step-pause">
                Paused{step.pause.since ? ` since ${date(step.pause.since)}` : ''}
                {step.pause.reason ? `: ${step.pause.reason}` : ''}
              </p>
            )}
            <StepRework reworks={step.reworks || 0} rounds={step.reworkRounds || []} />
          </>
        )}
      </div>
    </li>
  );
}

export const ReportWorkPanel: React.FC<{ workId: string; onClose: () => void }> = ({ workId, onClose }) => {
  const access = useAccess();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useDialogFocus(panelRef, true, onClose, { initialFocusRef: closeRef });

  const [loaded, setLoaded] = useState<{ id: string; data: WorkDetailData } | null>(null);
  const [error, setError] = useState<{ id: string; notFound: boolean; message: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    apiFetch<{ data: WorkDetailData }>(`/api/reports/v2/works/${encodeURIComponent(workId)}`)
      .then((res) => {
        if (!alive) return;
        if (!res?.data?.work) setError({ id: workId, notFound: true, message: '' });
        else setLoaded({ id: workId, data: res.data });
      })
      .catch((err: Error & { statusCode?: number }) => {
        if (alive) setError({ id: workId, notFound: err?.statusCode === 404, message: err?.message || 'Could not load the work' });
      });
    return () => {
      alive = false;
    };
  }, [workId, reloadKey]);

  const data = loaded && loaded.id === workId ? loaded.data : null;
  const failed = error && error.id === workId ? error : null;
  const w = data?.work ?? null;
  const canOpen = OPEN_WORK.some((p) => access.can(p));
  const openStep = data ? data.stuckAt?.stepId || data.steps.filter((s) => !s.isSkipped).at(-1)?.id || null : null;

  let body: React.ReactNode;
  if (failed?.notFound) {
    body = (
      <div className="p-6 text-center" data-testid="panel-notfound">
        <p className="text-base font-semibold text-ui-ink">This work isn’t available</p>
        <p className="text-sm text-ui-muted mt-1">It may have been removed, or you may not have access to it.</p>
      </div>
    );
  } else if (failed) {
    body = (
      <div className="p-5 space-y-3" role="alert" data-testid="panel-error">
        <p className="text-sm text-ui-ink">Could not load the work: {failed.message}</p>
        <button type="button" className="ui-btn ui-btn-primary h-11" onClick={() => setReloadKey((k) => k + 1)} data-testid="panel-retry">
          Try again
        </button>
      </div>
    );
  } else if (!data || !w) {
    body = (
      <div className="p-5 space-y-4" role="status" aria-busy="true" aria-label="Loading the work" data-testid="panel-loading">
        <div className="animate-pulse rounded-2xl bg-ui-ink/[0.06] h-16" />
        <div className="animate-pulse rounded-2xl bg-ui-ink/[0.06] h-12" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="animate-pulse rounded-2xl bg-ui-ink/[0.06] h-14" />
        ))}
      </div>
    );
  } else {
    const root = data.rootCause;
    body = (
      <div className="p-4 sm:p-5 space-y-4">
        <div className="space-y-2">
          <p className="text-xs text-ui-muted flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="inline-flex items-center gap-1.5" data-testid="panel-calendar">
              <span className={`cal-dot cal-${w.calendar}`} />
              {w.calendarName}
            </span>
            <span aria-hidden="true">·</span>
            <span>{w.contentType}</span>
            <span aria-hidden="true">·</span>
            <span data-testid="panel-publish">Publish {w.publishDate ? date(w.publishDate) : 'date not set'}</span>
          </p>
          <span className={`status-chip ${statusClass(BUCKET_TONE[w.bucket])} text-xs font-medium`} data-testid="panel-status">
            {w.bucketLabel}
          </span>
        </div>

        <p className="text-[15px] font-semibold text-ui-ink break-words" data-testid="panel-statusline">
          {statusLine(data)}
        </p>
        <p className="text-sm text-ui-text" data-testid="panel-total-reworks">
          Total reworks <span className="font-semibold text-ui-ink">{data.totalReworks ?? 0}</span>
        </p>

        {root && (
          <section className="rounded-2xl status-changes status-tint border p-3" aria-label="Root cause" data-testid="panel-rootcause">
            <p className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              Root cause
            </p>
            <p className="text-sm font-semibold mt-1 break-words" data-testid="panel-rootcause-text">
              {root.text}
            </p>
            {root.delayReason?.note && (
              <p className="text-sm mt-0.5 break-words" data-testid="panel-rootcause-note">
                “{root.delayReason.note}”
              </p>
            )}
          </section>
        )}

        <section aria-label="Steps">
          <h3 className="text-sm font-semibold text-ui-ink mb-3">Steps</h3>
          {data.steps.length === 0 ? (
            <p className="text-sm text-ui-muted" data-testid="panel-nosteps">
              No steps yet: they are created when the plan is approved.
            </p>
          ) : (
            <ol data-testid="panel-steps">
              {data.steps.map((s, i) => (
                <TimelineStep key={s.id} step={s} last={i === data.steps.length - 1} />
              ))}
            </ol>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden ui-scrim" data-testid="work-panel">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="absolute inset-y-0 right-0 w-full sm:max-w-xl flex sm:pl-10 pointer-events-none">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="w-full ui-drawer sm:rounded-l-ui-panel overflow-hidden pointer-events-auto flex flex-col h-full"
        >
          <div className="p-4 sm:p-5 border-b border-ui-line flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-xs text-ui-muted font-medium">Work detail</p>
              <h2 id={titleId} className="text-lg font-extrabold text-ui-ink tracking-tight break-words" data-testid="panel-title">
                {w ? w.topic : failed?.notFound ? 'Work not available' : 'Loading…'}
              </h2>
            </div>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="ui-icon-btn w-11 h-11 shrink-0" data-testid="panel-close">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden">{body}</div>
          {w && canOpen && openStep && (
            <div className="p-4 sm:p-5 border-t border-ui-line shrink-0">
              <Link to={`/work/${openStep}`} className="ui-btn ui-btn-secondary h-11 w-full sm:w-auto justify-center" data-testid="panel-open-work">
                <ExternalLink className="w-4 h-4" />
                Open work
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
