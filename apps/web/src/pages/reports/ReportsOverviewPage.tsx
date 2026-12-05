import React from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { ReportView } from './reportKit';

export * from './reportKit';

/**
 * Reports (R2): one page on the reports engine (GET /api/reports/v2). The report itself lives in
 * the shared kit (reportKit.tsx, R4) so the profile Report tab shows exactly the same thing.
 */
export const ReportsOverviewPage: React.FC = () => (
  <div className="min-h-screen p-4 sm:p-6 md:p-8 text-ui-text overflow-x-hidden">
    <div className="max-w-7xl mx-auto min-w-0">
      <ReportView
        downloads={{ printPath: '/reports/print' }}
        header={({ reload, loading }) => (
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] text-ui-muted font-medium flex items-center gap-1 mb-2">
                <BarChart3 className="w-3.5 h-3.5" />
                Live figures
              </div>
              <h1 className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink">Reports</h1>
              <p className="text-[15px] text-ui-muted mt-1.5 max-w-[70ch]">Works by publish date (IST): what was planned, what is done, what is pending and why delays happened.</p>
            </div>
            <button type="button" onClick={reload} disabled={loading} className="ui-btn ui-btn-secondary h-11 self-start md:self-auto">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        )}
      />
    </div>
  </div>
);
