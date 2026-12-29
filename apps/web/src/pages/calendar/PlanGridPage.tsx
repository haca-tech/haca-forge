import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PlanGrid } from './plan-grid/PlanGrid';
import { PlanReviewMode } from './plan-review/PlanReviewMode';
import { apiFetch } from '../../lib/api';
import { planMonthKey } from '@mmp/shared';

/** Link to the full-screen plan grid. Calendar, month and plan are in the URL so a reload keeps the place. */
export function planGridHref(opts: { calendar?: string; month?: string; planId?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.calendar && opts.calendar !== 'all') q.set('calendar', opts.calendar);
  if (opts.month) q.set('month', opts.month);
  if (opts.planId) q.set('plan', opts.planId);
  const s = q.toString();
  return `/calendar/plan-grid${s ? `?${s}` : ''}`;
}

/**
 * The first month from `fromMonth` ('YYYY-MM') that has no monthly plan for `calendar`. Individual
 * and cancelled plans do not count; a plan with no calendar is the SM Calendar's (as in the grid).
 */
export function nextFreeMonth(
  plans: Array<{ kind?: string; calendar?: string | null; periodStart?: string | Date | null; status?: string }>,
  calendar: string,
  fromMonth: string
): string {
  const taken = new Set(
    plans
      .filter((p) => p.kind === 'monthly' && (p.calendar || 'sm') === calendar && p.periodStart && !/^cancelled$/i.test(p.status || ''))
      .map((p) => planMonthKey(p.periodStart as string))
  );
  let [y, m] = fromMonth.split('-').map(Number);
  for (let i = 0; i < 240; i++) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (!taken.has(key)) return key;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return fromMonth;
}

/** The plan's own view in the Plans tab (individual plans have no grid of their own); `review` opens review mode (H3). */
export const planViewHref = (planId: string, review?: string | null) =>
  `/calendar?tab=plans&planId=${planId}${review !== undefined && review !== null ? `&review=${encodeURIComponent(review)}` : ''}`;

/** Full-screen plan grid workspace (rendered in Layout focus mode: header kept, sidebar hidden). */
export const PlanGridPage: React.FC = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // A link with an individual plan's id (older notices) opens that plan in the Plans tab instead.
  const [linkedPlan] = useState(() => params.get('plan') || '');
  // H3: ?review=<rowId|move> (with ?plan=) opens review mode on that item.
  const reviewKey = params.get('review');
  const [checked, setChecked] = useState(!linkedPlan);
  useEffect(() => {
    if (!linkedPlan) return;
    let alive = true;
    apiFetch<{ data: { kind?: string } }>(`/api/calendar-plans/${linkedPlan}`)
      .then((res) => {
        if (!alive) return;
        if (res.data?.kind === 'individual') navigate(planViewHref(linkedPlan, reviewKey), { replace: true });
        else setChecked(true);
      })
      .catch(() => alive && setChecked(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!checked) return <p className="p-6 text-sm text-ui-muted" role="status">Opening the plan…</p>;
  const planParam = params.get('plan');
  if (reviewKey !== null && planParam) {
    const withReview = (key: string | null) => {
      const next = new URLSearchParams(params);
      if (key === null) next.delete('review');
      else next.set('review', key);
      setParams(next, { replace: true });
    };
    return (
      <PlanReviewMode
        planId={planParam}
        reviewKey={reviewKey}
        onSelect={(key) => withReview(key)}
        onExit={() => withReview(null)}
        exitLabel="Open the plan grid"
      />
    );
  }
  return (
    <PlanGrid
      initialCalendar={params.get('calendar') || 'sm'}
      initialMonth={params.get('month') || undefined}
      initialPlanId={params.get('plan') || undefined}
      initialRowId={params.get('row') || undefined}
      onLocationChange={(loc) => {
        const next = new URLSearchParams();
        next.set('calendar', loc.calendar);
        next.set('month', loc.month);
        if (loc.planId) next.set('plan', loc.planId);
        if (next.toString() !== params.toString()) setParams(next, { replace: true });
      }}
      onClose={() => navigate('/calendar?tab=plans')}
    />
  );
};

export default PlanGridPage;
