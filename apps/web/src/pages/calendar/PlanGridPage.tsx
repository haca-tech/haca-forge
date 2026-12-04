import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PlanGrid } from './plan-grid/PlanGrid';
import { apiFetch } from '../../lib/api';

/** Link to the full-screen plan grid. Calendar, month and plan are in the URL so a reload keeps the place. */
export function planGridHref(opts: { calendar?: string; month?: string; planId?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.calendar && opts.calendar !== 'all') q.set('calendar', opts.calendar);
  if (opts.month) q.set('month', opts.month);
  if (opts.planId) q.set('plan', opts.planId);
  const s = q.toString();
  return `/calendar/plan-grid${s ? `?${s}` : ''}`;
}

/** The plan's own view in the Plans tab (individual plans have no grid of their own). */
export const planViewHref = (planId: string) => `/calendar?tab=plans&planId=${planId}`;

/** Full-screen plan grid workspace (rendered in Layout focus mode: header kept, sidebar hidden). */
export const PlanGridPage: React.FC = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // A link with an individual plan's id (older notices) opens that plan in the Plans tab instead.
  const [linkedPlan] = useState(() => params.get('plan') || '');
  const [checked, setChecked] = useState(!linkedPlan);
  useEffect(() => {
    if (!linkedPlan) return;
    let alive = true;
    apiFetch<{ data: { kind?: string } }>(`/api/calendar-plans/${linkedPlan}`)
      .then((res) => {
        if (!alive) return;
        if (res.data?.kind === 'individual') navigate(planViewHref(linkedPlan), { replace: true });
        else setChecked(true);
      })
      .catch(() => alive && setChecked(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!checked) return <p className="p-6 text-sm text-ui-muted" role="status">Opening the plan…</p>;
  return (
    <PlanGrid
      initialCalendar={params.get('calendar') || 'sm'}
      initialMonth={params.get('month') || undefined}
      initialPlanId={params.get('plan') || undefined}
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
