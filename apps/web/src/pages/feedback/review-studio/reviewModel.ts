import { useEffect, useState } from 'react';
import { CALENDARS, formatShortDate, istDayDiff } from '@mmp/shared';

/**
 * Review Studio (Phase RS): small pure helpers for the project, workflow, submission and timing
 * sections. Display only: nothing here decides anything.
 */

/** The label shown next to the stars once a rating is chosen. */
export const RATING_LABELS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'] as const;

/** One quiet info line for the reviewer of a step that may be checked in person. */
export const REVIEW_INFO_LINES: Record<string, string> = {
  Shoot: 'Check the footage with the videographer before approving the shoot.',
  Edit: 'Check the edited video with the editor before approving.',
  Design: 'Check the designs with the designer before approving.',
};

/** The keyboard shortcuts, listed under the "?" button (they work without it). */
export const REVIEW_SHORTCUTS: Array<[string, string]> = [
  ['1–5', 'Rating'],
  ['A', 'Approve (once rated)'],
  ['R', 'Request revision'],
  ['C', 'Comment'],
  ['[', 'Previous in the queue'],
  [']', 'Next in the queue'],
];

export const idOf = (v: unknown): string => {
  if (!v) return '';
  if (typeof v === 'string') return v;
  const o = v as { _id?: unknown; id?: unknown };
  return String(o._id || o.id || '');
};

export const calendarName = (key?: string | null): string =>
  (key && (CALENDARS as Record<string, { name: string }>)[key]?.name) || (key ? String(key) : '');

/** Who decides on a step of this calendar (the line read-only roles see instead of the panel). */
export const reviewerLine = (calendar?: string | null): string =>
  `${calendar === 'ads' ? 'The Marketing Growth Manager' : 'The Creative Manager'} or an Admin reviews this step.`;

/** The first non-empty line of the brief. */
export const briefFirstLine = (brief?: string | null): string =>
  String(brief || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) || '';

/** "drive.google.com" for a link (no "www."); '' when it is not a URL. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Whole IST calendar days from `earlier` to `later` (0 when either is missing). */
export const daysBetween = (later: unknown, earlier: unknown): number =>
  later && earlier ? istDayDiff(later as string, earlier as string) ?? 0 : 0;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "3 days after the due date" or "on time". */
export function submittedWhen(submittedAt?: string | null, due?: string | null): string {
  if (!submittedAt || !due) return '';
  const late = daysBetween(submittedAt, due);
  return late > 0 ? `${plural(late, 'day')} after the due date` : 'on time';
}

/** "In the queue for 2 days" (today: "In the queue since today"). */
export function queueLine(days: number): string {
  return days > 0 ? `In the queue for ${plural(days, 'day')}` : 'In the queue since today';
}

export interface WorkflowStep {
  id: string;
  title: string;
  stageKey: string;
  order: number;
  status: string;
  isSkipped: boolean;
  ownerName: string;
  deadline: string | null;
  approvedAt: string | null;
  approvedOutput: { version?: number; items?: Array<{ url?: string; kind?: string; name?: string }>; text?: string } | null;
}

/** Steps from GET /api/content-pieces/:id, in order. */
export function workflowSteps(raw: any[] | null | undefined): WorkflowStep[] {
  return (Array.isArray(raw) ? raw : [])
    .map((w) => ({
      id: idOf(w),
      title: String(w.title || w.stageKey || 'Step'),
      stageKey: String(w.stageKey || w.title || 'Step'),
      order: Number(w.stageOrder) || 0,
      status: String(w.status || ''),
      isSkipped: Boolean(w.isSkipped),
      ownerName: w.ownerId?.name || '',
      deadline: w.deadline || null,
      approvedAt: w.approvedAt || null,
      approvedOutput: w.approvedOutput || null,
    }))
    .sort((a, b) => a.order - b.order);
}

export type StepState = 'done' | 'review' | 'active' | 'todo' | 'skipped';

export function stepState(step: WorkflowStep, currentId: string): StepState {
  if (step.isSkipped) return 'skipped';
  if (step.status === 'Approved' || step.status === 'Published') return 'done';
  if (step.id === currentId) return 'review';
  if (step.status && step.status !== 'Not Started') return 'active';
  return 'todo';
}

/** The quiet timing line: only the parts that apply, no names. */
export function timingLine(opts: {
  stepName: string;
  due?: string | null;
  submittedAt?: string | null;
  previous?: WorkflowStep | null;
}): string {
  const parts: string[] = [];
  if (opts.due) parts.push(`${opts.stepName} due ${formatShortDate(opts.due)}`);
  if (opts.submittedAt) parts.push(`submitted ${formatShortDate(opts.submittedAt)}`);
  const prev = opts.previous;
  if (prev?.approvedAt && prev.deadline) {
    const late = daysBetween(prev.approvedAt, prev.deadline);
    if (late > 0) parts.push(`${prev.stageKey} was approved ${plural(late, 'day')} after its due date`);
  }
  return parts.join(' · ');
}

/** True at 1024 px and wider (the two-column layout). Desktop when the browser cannot tell. */
export function useIsDesktop(): boolean {
  const query = '(min-width: 1024px)';
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : true);
  const [desktop, setDesktop] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setDesktop(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return desktop;
}
