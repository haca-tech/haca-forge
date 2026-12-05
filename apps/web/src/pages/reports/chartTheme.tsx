import React from 'react';
import { ResponsiveContainer } from 'recharts';

/**
 * Chart colours, axis style and the chart frame shared by the reports (reportKit, the print view)
 * and the profile's Reviews tab. Moved out of the Phase 7 ReportViews in R6, unchanged.
 */
export const CHART_COLORS = { a: 'rgb(var(--ui-blue-rgb))', b: 'rgb(var(--ui-ink-rgb))', c: 'rgb(var(--ui-coral-rgb))' };

export const CHART_AXIS = { tick: { fontSize: 11, fill: 'rgb(var(--ui-muted-rgb))' }, stroke: 'rgb(var(--ui-muted-rgb))' };

/** A chart at full width on screen, at a fixed size in a print layout. */
export const ChartBox: React.FC<{ title: string; print?: boolean; children: React.ReactElement; testId?: string }> = ({ title, print, children, testId }) => (
  <figure className="glass-card p-4 sm:p-5 min-w-0 report-chart" data-testid={testId}>
    <figcaption className="text-sm font-semibold text-ui-ink mb-3">{title}</figcaption>
    {print ? (
      // Fixed size for paper; on a narrow screen it scrolls inside its own box instead of widening the page.
      <div className="max-w-full overflow-x-auto print:overflow-visible">
        <div style={{ width: 680, height: 260 }}>{React.cloneElement(children, { width: 680, height: 260 } as never)}</div>
      </div>
    ) : (
      <div className="h-[240px] sm:h-[260px] w-full" role="img" aria-label={title}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    )}
  </figure>
);
