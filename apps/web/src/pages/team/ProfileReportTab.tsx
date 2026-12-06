import React from 'react';
import { ShieldAlert, Star } from 'lucide-react';
import { COLLECTING_BASELINE } from '@mmp/shared';
import { ReportView, type ReportQuality } from '../reports/reportKit';
import { ReworkCoaching, ReworkDetails } from '../reports/reworkKit';

/**
 * Profile "Report" tab (R4): the same report as /reports with the Person filter fixed to this
 * profile (GET /api/reports/v2?person=<id>), so a person's numbers are identical on both screens.
 * Plus the person-only quality block. For coaching only; never compared with anyone else.
 */

const QualityCard: React.FC<{ title: string; testId: string; children: React.ReactNode }> = ({ title, testId, children }) => (
  <section className="glass-card p-4 sm:p-5 min-w-0" data-testid={testId} aria-label={title}>
    <h3 className="text-[13px] font-medium text-ui-muted">{title}</h3>
    <div className="mt-1">{children}</div>
  </section>
);

export const QualityBlock: React.FC<{ quality: ReportQuality | undefined | null }> = ({ quality }) => {
  if (!quality) return null;
  const max = quality.ratingDistribution ? Math.max(1, ...quality.ratingDistribution.map((d) => d.count)) : 1;
  return (
    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-3 gap-3" data-testid="profile-quality">
      <QualityCard title="Average rating" testId="quality-rating">
        {quality.averageRating !== null ? (
          <div className="flex items-baseline gap-1.5">
            <Star className="w-4 h-4 fill-current text-ui-ink self-center" aria-hidden="true" />
            <span className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink" data-testid="quality-rating-value">
              {quality.averageRating.toFixed(1)}
            </span>
          </div>
        ) : (
          <p className="text-base font-semibold text-ui-ink mt-1" data-testid="quality-rating-value">
            {COLLECTING_BASELINE}
          </p>
        )}
        <p className="text-[13px] text-ui-muted mt-1" data-testid="quality-rating-count">
          {quality.ratingsCount} {quality.ratingsCount === 1 ? 'rating' : 'ratings'} in this period
          {quality.averageRating === null ? ' (shown from 3)' : ''}
        </p>
      </QualityCard>
      <QualityCard title="Rating distribution" testId="quality-distribution">
        {quality.ratingDistribution ? (
          <ul className="space-y-1 mt-1" aria-label="Ratings by score">
            {[...quality.ratingDistribution].reverse().map((d) => (
              <li key={d.score} className="flex items-center gap-2 text-xs" data-testid={`quality-score-${d.score}`}>
                <span className="w-6 shrink-0 text-ui-muted tabular-nums">{d.score}★</span>
                <span className="flex-1 h-2 rounded-full bg-ui-ink/[0.06] overflow-hidden" aria-hidden="true">
                  <span className="block h-full rounded-full" style={{ width: `${(d.count / max) * 100}%`, background: 'rgb(var(--ui-blue-rgb))' }} />
                </span>
                <span className="w-6 shrink-0 text-right font-semibold text-ui-ink tabular-nums">{d.count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-ui-muted mt-1">Shown once there are 3 ratings.</p>
        )}
      </QualityCard>
      <QualityCard title="First-pass approval" testId="quality-firstpass">
        <div className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink" data-testid="quality-firstpass-value">
          {quality.firstPassRate === null ? 'No data' : `${quality.firstPassRate}%`}
        </div>
        <p className="text-[13px] text-ui-muted mt-1">
          {quality.firstPassBase > 0
            ? `${quality.firstPassCount} of ${quality.firstPassBase} finished review steps approved without changes`
            : 'No finished review steps in this period'}
        </p>
      </QualityCard>
    </div>
  );
};

export const COACHING_NOTE =
  "For coaching only: these are this person's own figures, the same as Reports shows for them; nothing is compared with anyone else.";

/** `canDownload`: team.profile.report (R5: Download PDF and Export CSV of this person's report). */
export const ProfileReportTab: React.FC<{ personId: string; canDownload?: boolean }> = ({ personId, canDownload }) => (
  <div className="space-y-4 min-w-0 overflow-x-hidden" data-testid="profile-report">
    <p className="p-3.5 rounded-xl bg-white/60 text-xs text-ui-muted flex items-start gap-2" data-testid="profile-coaching-note">
      <ShieldAlert className="w-4 h-4 text-ui-muted shrink-0" aria-hidden="true" />
      <span>{COACHING_NOTE}</span>
    </p>
    <ReportView
      fixedPerson={personId}
      extra={(data) => <QualityBlock quality={data.quality} />}
      reworkExtra={(data) => (
        <>
          <ReworkCoaching note={data.coaching} />
          <ReworkDetails details={data.reworkDetails} />
        </>
      )}
      downloads={canDownload ? { printPath: `/team/${encodeURIComponent(personId)}/report` } : undefined}
    />
  </div>
);
