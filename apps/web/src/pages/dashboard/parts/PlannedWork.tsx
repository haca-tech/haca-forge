import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Image as ImageIcon, Play } from 'lucide-react';
import { PLANNED_WORK_STATUSES, PLANNED_WORK_STATUS_LABEL, isDesignWorkType, workTitleDisplay, type PlannedWorkStatus } from '@mmp/shared';
import type { PlannedWorkItem } from './types';
import { WEEKDAY_SHORT, columnsFit, dayFill, dayName, dayTiles, defaultSelectedDay, mondayLead, plannedDays, plannedTotals, type PlannedDay } from './plannedCalendar';
import { EmptyState, ErrorState, Skeleton, plural } from './ui';

/** The reel or design mark on a tile (decorative; the status and type are in the text). */
const KindIcon: React.FC<{ type: string; size: number }> = ({ type, size }) =>
  isDesignWorkType(type) ? <ImageIcon style={{ width: size, height: size }} aria-hidden="true" /> : <Play style={{ width: size, height: size }} fill="currentColor" aria-hidden="true" />;

const kindWord = (type: string) => (isDesignWorkType(type) ? 'design' : 'reel');

/** What a day says to a screen reader: its name and how many works in each status (never colour alone). */
function dayLabel(d: PlannedDay, month: string, isToday: boolean): string {
  const name = `${dayName(d, month)}${isToday ? ', today' : ''}`;
  if (!d.items.length) return `${name}: nothing planned`;
  const t = plannedTotals(d.items);
  const parts = PLANNED_WORK_STATUSES.filter((s) => t[s] > 0).map((s) => `${t[s]} ${PLANNED_WORK_STATUS_LABEL[s].toLowerCase()}`);
  return `${name}: ${plural(d.items.length, 'work')}, ${parts.join(', ')}`;
}

/** The content width of an element (its inner box), kept up to date as the dashboard area resizes. */
function useContentWidth(ref: React.RefObject<HTMLElement>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = window.getComputedStyle(el);
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      setWidth(Math.max(0, el.getBoundingClientRect().width - pad));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

interface Props {
  month: string;
  today: string;
  items: PlannedWorkItem[] | null | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenWork: (id: string) => void;
}

export function PlannedWork({ month, today, items, loading, error, onRetry, onOpenWork }: Props) {
  const days = useMemo(() => plannedDays(month, items || []), [month, items]);
  const totals = useMemo(() => plannedTotals(items || []), [items]);
  const [selected, setSelected] = useState<string>(() => defaultSelectedDay(days, today));
  // A new month (or its first load) starts again from the default day.
  const loaded = Boolean(items);
  useEffect(() => {
    setSelected(defaultSelectedDay(days, today));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, loaded]);
  const picked = days.find((d) => d.key === selected) || days[0];
  const lead = mondayLead(days);
  // Day columns only when every day fits in the dashboard's content area; otherwise the month grid.
  const sectionRef = useRef<HTMLElement>(null);
  const wide = columnsFit(useContentWidth(sectionRef), days.length);

  const totalsRow = (
    <div className="flex flex-wrap items-center gap-2" data-testid="planned-totals">
      {PLANNED_WORK_STATUSES.map((s: PlannedWorkStatus) => (
        <span key={s} className="inline-flex items-center gap-2 h-9 px-3.5 rounded-ds-chip bg-ds-quiet font-semibold whitespace-nowrap text-[13px]">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: `var(--ds-${s === 'done' ? 'done' : s === 'in_progress' ? 'progress' : 'notdone'})` }} aria-hidden="true" />
          {PLANNED_WORK_STATUS_LABEL[s]}
          <span className="font-bold" data-testid={`planned-total-${s}`}>
            {totals[s]}
          </span>
        </span>
      ))}
    </div>
  );

  return (
    <section ref={sectionRef} aria-labelledby="planned-work-title" data-testid="section-planned" data-layout={wide ? 'columns' : 'grid'} className="ds-scope rounded-ds-panel bg-ds-soft shadow-ds-card p-4 sm:p-6 min-w-0">
      <div className={`flex flex-wrap items-center gap-2 ${wide ? 'mb-[18px]' : 'mb-4'}`}>
        <h2 id="planned-work-title" className="m-0 flex-1 basis-[200px] text-ds-section text-ui-ink">
          Planned work
        </h2>
        {items && totalsRow}
      </div>

      {error && !items ? (
        <ErrorState title="Planned work did not load" onRetry={onRetry} testId="planned-error" />
      ) : loading && !items ? (
        <Skeleton rows={3} testId="planned-loading" />
      ) : (
        <>
          {/* Wide enough for every day: one column per day, three tiles each. */}
          {wide ? (
          <div className="-m-[5px] p-[5px] overflow-x-auto" data-testid="planned-columns">
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(30px, 1fr))` }}>
              {days.map((d) => {
                const isToday = d.key === today;
                const on = d.key === picked?.key;
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setSelected(d.key)}
                    aria-pressed={on}
                    aria-label={dayLabel(d, month, isToday)}
                    data-testid={`pw-col-${d.day}`}
                    className={`relative min-w-0 p-0 rounded-ds-tile bg-transparent flex flex-col gap-1 text-ds-ink ${on ? 'shadow-ds-selected' : ''}`}
                  >
                    <span
                      className={`h-[46px] rounded-ds-tile flex flex-col items-center justify-center leading-tight ${isToday ? 'bg-ds-violet text-white' : d.weekend ? 'bg-[#e3e5ea]' : 'bg-ds-quiet'}`}
                      data-testid={isToday ? 'pw-today' : undefined}
                    >
                      <span className="text-[11px]">{WEEKDAY_SHORT[d.weekday]}</span>
                      <span className="text-[15px] font-semibold">{d.day}</span>
                    </span>
                    {dayTiles(d.items).map((t, i) =>
                      t.more ? (
                        <span key={i} className="h-[38px] rounded-ds-tile bg-ds-ink text-white grid place-items-center text-xs font-bold" data-testid="pw-more">
                          +{t.more}
                        </span>
                      ) : t.item ? (
                        <span key={i} className={`h-[38px] rounded-ds-tile grid place-items-center ds-fill-${t.item.status}`} data-testid="pw-tile" data-status={t.item.status}>
                          <KindIcon type={t.item.type} size={15} />
                        </span>
                      ) : (
                        <span key={i} className={`h-[38px] rounded-ds-tile ${d.weekend ? 'ds-hatch' : 'bg-ds-quiet'}`} data-testid="pw-empty" />
                      ),
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          ) : (
          /* Narrower: a month grid starting on Monday; each day filled with its works' colours. */
          <div data-testid="planned-grid">
            <div className="grid grid-cols-7 gap-[5px] text-center text-xs text-ds-muted" role="presentation">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => (
                <span key={w} aria-hidden="true">
                  {w}
                </span>
              ))}
              {Array.from({ length: lead }).map((_, i) => (
                <span key={`lead-${i}`} aria-hidden="true" data-testid="pw-lead" />
              ))}
              {days.map((d) => {
                const isToday = d.key === today;
                const on = d.key === picked?.key;
                const fill = dayFill(d.items);
                const ring = on ? '0 0 0 2px #fff, 0 0 0 4px var(--ds-ink)' : isToday ? '0 0 0 2px #fff, 0 0 0 4px var(--ds-violet)' : 'none';
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setSelected(d.key)}
                    aria-pressed={on}
                    aria-label={dayLabel(d, month, isToday)}
                    data-testid={`pw-day-${d.day}`}
                    className={`min-w-0 h-[46px] rounded-ds-cell p-0 text-[15px] font-semibold ${!fill ? (d.weekend ? 'ds-hatch text-ds-muted' : 'bg-ds-quiet text-ds-muted') : d.items.length === 1 ? `ds-fill-${d.items[0].status}` : 'text-ds-ink'}`}
                    style={{ ...(fill && d.items.length > 1 ? { background: fill } : {}), boxShadow: ring }}
                  >
                    <span className={`inline-block min-w-[26px] leading-[26px] rounded-ds-cell ${d.items.length > 1 ? 'bg-white/90' : isToday && !fill ? 'bg-white' : ''}`}>{d.day}</span>
                  </button>
                );
              })}
            </div>
          </div>
          )}

          {/* The selected day's works; each opens the work. */}
          <div aria-live="polite" className={wide ? 'mt-[18px] flex flex-row flex-wrap items-center gap-2.5' : 'mt-4 flex flex-col gap-1.5 border-t border-ds-line pt-3.5'} data-testid="planned-day">
            <span className={`font-semibold ${wide ? 'basis-[150px] shrink-0' : ''}`} data-testid="planned-day-name">
              {picked ? dayName(picked, month) : ''}
            </span>
            {picked && picked.items.length === 0 ? (
              (items || []).length === 0 ? (
                <EmptyState title={`Nothing planned yet`} text="No work goes live this month on this calendar." testId="planned-empty" />
              ) : (
                <span className={`text-ds-muted ${wide ? 'leading-[56px]' : ''}`} data-testid="planned-day-none">
                  Nothing planned this day.
                </span>
              )
            ) : (
              picked?.items.map((it) => {
                const shown = workTitleDisplay(it.title, it.type);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => onOpenWork(it.id)}
                    className={`min-w-0 min-h-[48px] flex items-center gap-3 rounded-ds-chip text-left ${wide ? 'flex-[0_1_292px] h-14 pl-2 pr-[18px] bg-ds-quiet hover:bg-ui-card-hover' : 'px-0'}`}
                    data-testid="planned-day-item"
                  >
                    <span className={`shrink-0 w-10 h-10 rounded-ds-cell grid place-items-center ds-fill-${it.status}`}>
                      <KindIcon type={it.type} size={18} />
                    </span>
                    <span className="flex-1 min-w-0 leading-snug">
                      <span className="block font-semibold truncate" title={shown.urlOnly ? it.title : shown.title}>
                        {shown.title}
                      </span>
                      <span className="block text-[13px] text-ds-muted">
                        {PLANNED_WORK_STATUS_LABEL[it.status]}
                        <span className="sr-only">, {kindWord(it.type)}</span>
                      </span>
                    </span>
                    {!wide && <ChevronRight className="w-4 h-4 shrink-0 text-ds-muted" aria-hidden="true" />}
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </section>
  );
}
