import React, { useId, useState } from 'react';
import { ChevronDown, ChevronUp, MessageSquareText, RotateCcw } from 'lucide-react';
import {
  REWORK_CAUSE_GROUP_LABELS,
  formatShortDate,
  type ReworkCauseGroup,
  type ReworkCoachingNote,
  type ReworkDetail,
  type ReworkRound,
  type ReworkSummary,
} from '@mmp/shared';

/**
 * Rework (display only): the figures GET /api/reports/v2 and /works/:id return, laid out as is.
 * 1 rework = 1 "Request changes" decision on a step version, counted by the day it was decided.
 * Never a ranking, never compared between people, no effect on anything else.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const date = (key: string | null | undefined) => (key ? formatShortDate(key) : 'No date');

/** Cause groups in a calm, neutral look (worker side is not an alarm). */
const GROUP_CLASS: Record<ReworkCauseGroup, string> = {
  worker_side: 'border-ui-ink/25 text-ui-ink',
  not_worker_side: 'border-ui-line text-ui-text',
  other: 'border-ui-line text-ui-muted',
  not_recorded: 'border-dashed border-ui-line text-ui-muted',
};
const GROUP_BAR: Record<ReworkCauseGroup, string> = {
  worker_side: 'rgb(var(--ui-blue-rgb))',
  not_worker_side: '#8a93a3',
  other: '#c3c9d4',
  not_recorded: '#e1e5ec',
};

export const CauseGroupChip: React.FC<{ group: ReworkCauseGroup | null; label?: string | null }> = ({ group, label }) =>
  group ? (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${GROUP_CLASS[group]}`} data-testid="rework-group-chip">
      {label || REWORK_CAUSE_GROUP_LABELS[group]}
    </span>
  ) : null;

/** The rounds of one step (or one person's rounds): date, version, reviewer, cause and group, note. */
export const ReworkRoundsList: React.FC<{ rounds: Array<ReworkRound | ReworkDetail>; withWork?: boolean; testId?: string }> = ({ rounds, withWork, testId = 'rework-rounds' }) => (
  <ol className="space-y-2" data-testid={testId}>
    {rounds.map((r, i) => {
      const d = r as ReworkDetail;
      return (
        <li key={`${withWork ? d.stepId : ''}-${r.version}-${i}`} className="rounded-xl border border-ui-line p-2.5 min-w-0" data-testid="rework-round">
          {withWork && (
            <p className="text-xs font-semibold text-ui-ink break-words" data-testid="rework-round-work">
              {d.topic || 'Untitled'} · {d.stageKey}
            </p>
          )}
          <p className="text-xs text-ui-text flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="font-semibold text-ui-ink" data-testid="rework-round-date">
              {date(r.date)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Version {r.version}</span>
            {r.reviewerName && (
              <>
                <span aria-hidden="true">·</span>
                <span>Sent back by {r.reviewerName}</span>
              </>
            )}
          </p>
          <p className="text-xs mt-1 flex flex-wrap items-center gap-1.5">
            {r.cause ? (
              <>
                <span className="font-medium text-ui-ink" data-testid="rework-round-cause">
                  {r.cause}
                </span>
                <CauseGroupChip group={r.causeGroup} label={r.causeGroupLabel} />
              </>
            ) : (
              <span className="text-ui-muted">Cause shown to the step owner and leads</span>
            )}
          </p>
          {r.comment && (
            <p className="text-xs text-ui-muted mt-1 break-words flex items-start gap-1" data-testid="rework-round-comment">
              <MessageSquareText className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
              <span>“{r.comment}”</span>
            </p>
          )}
        </li>
      );
    })}
  </ol>
);

/** Work panel, per step: "Rework N rounds", opening the rounds. Nothing when the step had none. */
export const StepRework: React.FC<{ reworks: number; rounds: ReworkRound[] }> = ({ reworks, rounds }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!reworks) return null;
  return (
    <div className="mt-1.5" data-testid="step-rework">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[32px] text-xs font-semibold text-ui-ink hover:underline"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        data-testid="step-rework-toggle"
      >
        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        Rework {plural(reworks, 'round')}
        {open ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
      </button>
      {open && (
        <div id={id} className="mt-1.5">
          <ReworkRoundsList rounds={rounds} />
        </div>
      )}
    </div>
  );
};

/**
 * The rework card (Reports and the profile): reworks decided in the period, steps sent back,
 * first pass, and the causes in groups. `children`: the profile's "View details".
 */
export const ReworkCard: React.FC<{ rework: ReworkSummary | undefined | null; children?: React.ReactNode }> = ({ rework, children }) => {
  if (!rework) return null;
  const groupMax = Math.max(1, ...rework.byCauseGroup.map((g) => g.count));
  const causes = rework.byCause.filter((c) => c.count > 0);
  return (
    <section className="glass-card p-4 sm:p-5 min-w-0" aria-label="Rework" data-testid="rework-card">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="min-w-0">
          <h2 className="text-[13px] font-medium text-ui-muted">Rework</h2>
          <div className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink mt-1" data-testid="rework-total">
            {rework.totalReworks}
          </div>
          <div className="text-[13px] text-ui-muted mt-1 space-y-0.5 break-words">
            <div data-testid="rework-sent-back">
              {rework.totalReworks === 1 ? 'change request' : 'change requests'} in this period · {plural(rework.stepsSentBack, 'step')} sent back
            </div>
            {rework.onOtherWorks > 0 && <div data-testid="rework-other-works">{rework.onOtherWorks} on works published in another period</div>}
            <div data-testid="rework-firstpass">
              First pass:{' '}
              <span className="font-semibold text-ui-text">{rework.firstPassRate === null ? 'No reviewed steps' : `${rework.firstPassRate}%`}</span>
              {rework.reviewedSteps > 0 && ` (${rework.firstPassSteps} of ${plural(rework.reviewedSteps, 'reviewed step')})`}
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <h3 className="text-[13px] font-medium text-ui-muted">By cause group</h3>
          <ul className="space-y-1.5 mt-2" aria-label="Reworks by cause group" data-testid="rework-groups">
            {rework.byCauseGroup.map((g) => (
              <li key={g.group} className="flex items-center gap-2 text-xs" data-testid={`rework-group-${g.group}`}>
                <span className="w-28 shrink-0 text-ui-text truncate" title={g.label}>
                  {g.label}
                </span>
                <span className="flex-1 h-2 rounded-full bg-ui-ink/[0.06] overflow-hidden" aria-hidden="true">
                  <span className="block h-full rounded-full" style={{ width: `${(g.count / groupMax) * 100}%`, background: GROUP_BAR[g.group] }} />
                </span>
                <span className="w-6 shrink-0 text-right font-semibold text-ui-ink tabular-nums">{g.count}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <h3 className="text-[13px] font-medium text-ui-muted">By cause</h3>
          {causes.length === 0 ? (
            <p className="text-xs text-ui-muted mt-2" data-testid="rework-causes-none">
              No change requests in this period.
            </p>
          ) : (
            <ul className="mt-2 space-y-1" aria-label="Reworks by cause" data-testid="rework-causes">
              {causes.map((c) => (
                <li key={c.cause} className="flex items-center justify-between gap-2 text-xs min-w-0" data-testid="rework-cause">
                  <span className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="text-ui-text">{c.cause}</span>
                    <CauseGroupChip group={c.group} />
                  </span>
                  <span className="font-semibold text-ui-ink tabular-nums shrink-0">{c.count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {children}
    </section>
  );
};

/** The profile's "View details": every rework of this person in the period, newest first. */
export const ReworkDetails: React.FC<{ details: ReworkDetail[] | undefined | null }> = ({ details }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!details || details.length === 0) return null;
  return (
    <div className="mt-3 border-t border-ui-line pt-3">
      <button
        type="button"
        className="ui-btn ui-btn-secondary h-11"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        data-testid="rework-details-toggle"
      >
        {open ? 'Hide details' : 'View details'}
        {open ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
      </button>
      {open && (
        <div id={id} className="mt-3">
          <ReworkRoundsList rounds={details} withWork testId="rework-details" />
        </div>
      )}
    </div>
  );
};

/** The needs-coaching note: only when the API sends it (leaders, someone else's report). */
export const ReworkCoaching: React.FC<{ note: ReworkCoachingNote | undefined | null }> = ({ note }) =>
  note ? (
    <p className="mt-3 p-3 rounded-xl bg-white/60 border border-ui-line text-sm text-ui-ink" role="note" data-testid="rework-coaching">
      {note.text}
    </p>
  ) : null;
