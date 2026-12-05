import React, { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartBox, CHART_AXIS, CHART_COLORS } from '../reports/chartTheme';
import { reviewerFigureRows, type FigureRow, type ReviewerKpis } from './profileFigures';

/**
 * The profile's Reviews tab (Phase 8): the period picker, the Creative Manager's review figures
 * and charts. The worker cards, charts and the old download were removed in R6 (the Report tab
 * and its PDF/CSV replace them).
 */

export interface PeriodChoice {
  period: 'month' | '3months' | 'custom';
  from?: string;
  to?: string;
}

/** This month, last 3 months, or a custom range (IST days). */
export const PeriodPicker: React.FC<{ value: PeriodChoice; onChange: (v: PeriodChoice) => void; label?: string }> = ({ value, onChange, label }) => {
  const [from, setFrom] = useState(value.from || '');
  const [to, setTo] = useState(value.to || '');
  return (
    <div className="flex flex-wrap items-end gap-2" role="group" aria-label="Period">
      <label className="text-[13px] font-medium text-ui-muted space-y-1">
        <span className="block">Period{label ? `: ${label}` : ''}</span>
        <select
          className="ui-select h-11"
          value={value.period}
          onChange={(e) => onChange({ period: e.target.value as PeriodChoice['period'], from, to })}
          data-testid="profile-period"
        >
          <option value="month">This month</option>
          <option value="3months">Last 3 months</option>
          <option value="custom">Custom range</option>
        </select>
      </label>
      {value.period === 'custom' && (
        <>
          <label className="text-[13px] font-medium text-ui-muted space-y-1">
            <span className="block">From</span>
            <input type="date" className="ui-input h-11" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="profile-period-from" />
          </label>
          <label className="text-[13px] font-medium text-ui-muted space-y-1">
            <span className="block">To</span>
            <input type="date" className="ui-input h-11" value={to} onChange={(e) => setTo(e.target.value)} data-testid="profile-period-to" />
          </label>
          <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={!from || !to || from > to} onClick={() => onChange({ period: 'custom', from, to })}>
            Apply
          </button>
        </>
      )}
    </div>
  );
};

/** KPI cards from figure rows. The "last period" line is plain text: no colours, arrows or wording. */
export const FigureCards: React.FC<{ rows: FigureRow[]; testPrefix: string; print?: boolean }> = ({ rows, testPrefix, print }) => (
  <div className={`grid gap-3 ${print ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
    {rows.map((r) => (
      <div key={r.key} className="glass-card p-4 min-w-0" data-testid={`${testPrefix}-${r.key}`}>
        <div className="text-[13px] font-medium text-ui-muted">{r.label}</div>
        <div className="text-[22px] font-extrabold text-ui-ink tabular-nums leading-tight mt-1 break-words" data-testid={`${testPrefix}-${r.key}-value`}>
          {r.value}
        </div>
        <div className="text-xs text-ui-muted mt-1 break-words">{r.basis}</div>
        {r.last && <div className="text-xs text-ui-muted mt-1" data-testid={`${testPrefix}-${r.key}-last`}>{r.last}</div>}
      </div>
    ))}
  </div>
);

export const ReviewerCards: React.FC<{ ch: ReviewerKpis; print?: boolean }> = ({ ch, print }) => (
  <div className="space-y-2">
    <FigureCards rows={reviewerFigureRows(ch)} testPrefix="review" print={print} />
    {ch.cards.legacyNote && <p className="text-xs text-ui-muted" data-testid="review-legacy-note">{ch.cards.legacyNote}</p>}
  </div>
);

const EmptyNote: React.FC<{ show: boolean; text: string }> = ({ show, text }) => (show ? <p className="text-xs text-ui-muted mt-2">{text}</p> : null);

export const ReviewerCharts: React.FC<{ ch: ReviewerKpis; print?: boolean }> = ({ ch, print }) => (
  <div className={`grid gap-4 ${print ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}`}>
    <ChartBox title="Reviews per week" print={print} testId="chart-reviews-per-week">
      <LineChart data={ch.charts.reviewsPerWeek.map((w) => ({ ...w, label: w.week.slice(5) }))}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--ui-line)" />
        <XAxis dataKey="label" {...CHART_AXIS} />
        <YAxis allowDecimals={false} {...CHART_AXIS} width={28} />
        <Tooltip />
        <Line type="monotone" dataKey="reviews" name="Reviews" stroke={CHART_COLORS.b} strokeWidth={2} isAnimationActive={!print} />
      </LineChart>
    </ChartBox>
    <ChartBox title="Ratings given" print={print} testId="chart-ratings-given">
      <BarChart data={ch.charts.ratingsGiven.map((r) => ({ ...r, label: `${r.score} ★` }))}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--ui-line)" />
        <XAxis dataKey="label" {...CHART_AXIS} />
        <YAxis allowDecimals={false} {...CHART_AXIS} width={28} />
        <Tooltip />
        <Bar dataKey="count" name="Ratings" fill={CHART_COLORS.a} isAnimationActive={!print} />
      </BarChart>
    </ChartBox>
    <div className={print ? '' : 'lg:col-span-2'}>
      <ChartBox title="Root causes used" print={print} testId="chart-root-causes-used">
        <BarChart data={ch.charts.rootCausesUsed} layout="vertical" margin={{ left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--ui-line)" />
          <XAxis type="number" allowDecimals={false} {...CHART_AXIS} />
          <YAxis type="category" dataKey="cause" width={150} {...CHART_AXIS} />
          <Tooltip />
          <Bar dataKey="count" name="Classified" fill={CHART_COLORS.c} isAnimationActive={!print} />
        </BarChart>
      </ChartBox>
      <EmptyNote show={ch.charts.rootCausesUsed.every((c) => c.count === 0)} text="No root causes classified in this period." />
    </div>
  </div>
);
