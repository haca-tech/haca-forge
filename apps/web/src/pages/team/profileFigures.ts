/**
 * Profile KPI figures (Phase 8): the shape of GET /api/team/:id/kpis and the review figure rows
 * for the Reviews tab. One person's own figures only.
 */
export interface FigureRow {
  key: string;
  label: string;
  value: string;
  basis: string;
  /** The same person's figure for the period before, as plain text (no colour or arrows). */
  last: string | null;
}

export interface WorkerKpis {
  cards: {
    assigned: number;
    completed: number;
    inProgress: number;
    openOverdue: number;
    blocked: number;
    onTime: { rate: number | null; onTime: number; total: number; delayedByEarlier: number; delayedText: string };
    late: { rate: number | null; late: number; total: number; doneLateCount: number };
    changesRequested: { rate: number | null; withChangeRequest: number; reviewed: number };
    rework: { rounds: number; rate: number | null; reviewed: number };
    firstPass: { label: string; rate: number | null; approvedFirstTime: number; total: number };
    rating: { count: number; average: number | null; text: string };
    workTime: { label: string; totalMs: number; totalText: string; byStepType: { stepType: string; ms: number; text: string }[]; steps: number; fromHistory: number; partial: boolean; note: string | null };
  };
  lastPeriod: {
    period: { from: string; to: string; label: string };
    completed: number;
    onTimeRate: number | null;
    lateRate: number | null;
    changesRequestedRate: number | null;
    reworkRate: number | null;
    firstPassRate: number | null;
    ratingText: string;
  };
  charts: {
    monthlyTrend: { month: string; completed: number; onTimeRate: number | null }[];
    ratingDistribution: { score: number; count: number }[];
    rootCauses: { cause: string; count: number }[];
    classifiedRevisions: number;
    byStepType: { stepType: string; count: number }[];
    byCalendar: { calendar: string; count: number }[];
  };
  steps?: ProfileStepRow[];
}

export interface ReviewerKpis {
  cards: {
    reviews: number;
    approvals: number;
    changesRequested: number;
    avgApprovalWait: { ms: number | null; text: string; basedOn: number };
    queue: { label: string; waiting: number; oldestMs: number | null; text: string; oldestSince: string | null };
    planApprovals: number;
    legacyApprovals: number;
    legacyNote: string | null;
  };
  charts: {
    reviewsPerWeek: { week: string; reviews: number }[];
    ratingsGiven: { score: number; count: number }[];
    rootCausesUsed: { cause: string; count: number }[];
  };
}

export interface ProfileStepRow {
  id: string;
  project: string;
  stepType: string;
  status: string;
  dueDate: string | null;
  firstSubmitted: string | null;
  firstSubmittedFromHistory: boolean;
  labels: string[];
  elapsedMs: number | null;
  elapsedFromHistory: boolean;
  /** Time spent on rework rounds; null when never reworked. */
  reworkMs?: number | null;
  rating: number | null;
}

export interface ProfileKpiData {
  person: { _id: string; name: string; preferredName: string; role: string; jobRole: string; department: string | null; status: string };
  period: { kind: string; from: string; to: string; label: string };
  worker: WorkerKpis | null;
  creativeHead: ReviewerKpis | null;
  canDownload: boolean;
  note: string;
}

const n = (v: number) => String(v);

export function reviewerFigureRows(r: ReviewerKpis): FigureRow[] {
  const c = r.cards;
  return [
    { key: 'reviews', label: 'Reviews completed', value: n(c.reviews), basis: 'Decisions in the period', last: null },
    { key: 'approvals', label: 'Approvals', value: n(c.approvals), basis: c.legacyNote || 'Submission decisions', last: null },
    { key: 'changesRequested', label: 'Changes requested', value: n(c.changesRequested), basis: 'Submission decisions', last: null },
    { key: 'avgWait', label: 'Average approval wait', value: c.avgApprovalWait.text, basis: `Submission to decision, ${c.avgApprovalWait.basedOn} decisions`, last: null },
    { key: 'queue', label: c.queue.label, value: c.queue.text, basis: `${c.queue.waiting} waiting now${c.queue.oldestSince ? `; since ${c.queue.oldestSince}` : ''}`, last: null },
    { key: 'planApprovals', label: 'Plan approvals completed', value: n(c.planApprovals), basis: 'In the period', last: null },
  ];
}

export const profileQuery = (p: { period: string; from?: string; to?: string }) =>
  new URLSearchParams(p.period === 'custom' ? { period: 'custom', from: p.from || '', to: p.to || '' } : { period: p.period }).toString();
