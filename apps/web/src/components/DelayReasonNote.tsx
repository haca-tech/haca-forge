import React from 'react';
import { Clock } from 'lucide-react';

/** A delay reason as the API sends it (WorkItem.delayReasons entry). Display only. */
export interface DelayReasonView {
  category: string;
  note: string;
  daysLate?: number | null;
  /** The previous step's delay, or { kind: 'arrived_late', daysLate } (the step reached its owner late). */
  upstream?: { kind?: 'arrived_late'; stageKey?: string; ownerName?: string; daysLate?: number } | null;
  kind?: 'submission' | 'post';
  version?: number | null;
  at?: string;
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** "Late by N day(s) — <category>: <note>" */
export function delayReasonText(r: DelayReasonView): string {
  const late = r.daysLate && r.daysLate > 0 ? `Late by ${days(r.daysLate)}` : 'Late';
  return `${late} — ${r.category}: ${r.note}`;
}

/**
 * "Caused by <Stage> approved N day(s) late", "Reached the owner N day(s) after its deadline",
 * or '' when there was no upstream delay.
 */
export function upstreamText(r: DelayReasonView): string {
  const up = r.upstream;
  if (up?.kind === 'arrived_late') return `Reached the owner ${days(up.daysLate || 0)} after its deadline`;
  if (!up?.stageKey) return '';
  return `Caused by ${up.stageKey}${up.ownerName ? ` (${up.ownerName})` : ''} approved ${days(up.daysLate || 0)} late`;
}

/** The one-line tooltip text for a chip. */
export function delayTooltip(r: DelayReasonView): string {
  const up = upstreamText(r);
  return up ? `${delayReasonText(r)}. ${up}` : delayReasonText(r);
}

/** The read-only delay reason panel (Review Studio, Review Hub, Work Detail). */
export const DelayReasonNote: React.FC<{ reason?: DelayReasonView | null; className?: string }> = ({ reason, className = '' }) => {
  if (!reason?.category) return null;
  const up = upstreamText(reason);
  return (
    <div className={`p-3 rounded-xl status-tint status-waiting text-[13px] space-y-0.5 ${className}`} data-testid="delay-reason-note">
      <p className="flex items-start gap-1.5 text-ui-ink">
        <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="break-words">{delayReasonText(reason)}</span>
      </p>
      {up && <p className="pl-[22px] text-ui-text" data-testid="delay-reason-upstream">{up}</p>}
    </div>
  );
};

/** A small chip with the reason in its tooltip (Tracker row, profile Work tab). */
export const DelayReasonChip: React.FC<{ reason?: DelayReasonView | null }> = ({ reason }) => {
  if (!reason?.category) return null;
  const tip = delayTooltip(reason);
  return (
    <span className="status-chip status-waiting text-[11px] self-start inline-flex items-center gap-1" title={tip} data-testid="delay-reason-chip">
      <Clock className="w-3 h-3" aria-hidden="true" />
      Delay reason
      <span className="sr-only">: {tip}</span>
    </span>
  );
};
