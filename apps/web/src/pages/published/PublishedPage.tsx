import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, LayoutGrid, List as ListIcon, MoreHorizontal, Search, SlidersHorizontal, X } from 'lucide-react';
import { CALENDAR_LIST, monthKeyInAppTz } from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { useAccess } from '../../lib/access';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { EditLiveLinkDialog } from '../../components/EditLiveLinkDialog';
import { safeHref } from './EmbedFrame';
import { PublishedPanel } from './PublishedPanel';
import {
  CalendarMark,
  PLATFORM_LABEL,
  Thumb,
  copyText,
  dateLine,
  typeCountText,
  type PublishedDetail,
  type PublishedItem,
  type PublishedList,
  type PublishedTab,
} from './publishedKit';

export type { PublishedItem } from './publishedKit';

const NO_CALENDAR = 'none';
/** The permissions the work page's API accepts (GET /api/work/:id), as on the Reports work panel. */
const OPEN_WORK = ['work.view_all', 'work.update.own', 'work.request'];
const TAB_LABEL: Record<PublishedTab, string> = { posted: 'Posted', handed_over: 'Handed over' };

/** Filters live in the URL. No month = this month; month=all = every month. */
function filtersFrom(params: URLSearchParams) {
  const tab: PublishedTab = params.get('tab') === 'handed_over' ? 'handed_over' : 'posted';
  return {
    tab,
    view: params.get('view') === 'list' ? ('list' as const) : ('grid' as const),
    month: params.get('month') || monthKeyInAppTz(),
    calendar: params.get('calendar') || '',
    type: params.get('type') || '',
    q: params.get('q') || '',
    page: Math.max(1, Number(params.get('page')) || 1),
  };
}
type Filters = ReturnType<typeof filtersFrom>;

const monthLabel = (month: string) =>
  month === 'all' ? 'All months' : new Date(`${month}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const calendarLabel = (key: string) => (key === NO_CALENDAR ? 'No calendar' : CALENDAR_LIST.find((c) => c.id === key)?.name || key);

/** The ⋯ menu on a card or row: Copy link, Edit live link (permission), Open work. */
const ItemMenu: React.FC<{ item: PublishedItem; canOpen: boolean; onEdit: () => void }> = ({ item, canOpen, onEdit }) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const showCopy = Boolean(item.liveUrl);
  const showEdit = item.canEditLiveLink;
  const showWork = canOpen && Boolean(item.workId);
  if (!showCopy && !showEdit && !showWork) return null;
  const itemCls = 'flex w-full items-center min-h-[44px] px-3 text-left text-sm text-ui-ink hover:bg-ui-ink/[0.05] rounded-xl';
  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        className="ui-icon-btn h-11 w-11"
        aria-label={`More actions: ${item.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="item-menu"
      >
        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 bottom-full mb-1 z-20 w-48 rounded-2xl border border-ui-line bg-white p-1 shadow-lg">
          {showCopy && (
            <button
              type="button"
              role="menuitem"
              className={itemCls}
              onClick={async () => {
                setCopied((await copyText(item.liveUrl)) ? 'Link copied' : 'Copy failed');
                setTimeout(() => {
                  setCopied(null);
                  setOpen(false);
                }, 1200);
              }}
            >
              <span aria-live="polite">{copied || 'Copy link'}</span>
            </button>
          )}
          {showEdit && (
            <button
              type="button"
              role="menuitem"
              className={itemCls}
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            >
              Edit live link
            </button>
          )}
          {showWork && (
            <Link role="menuitem" to={`/work/${item.workId}`} className={itemCls}>
              Open work
            </Link>
          )}
        </div>
      )}
    </div>
  );
};

const OpenLive: React.FC<{ item: PublishedItem; compact?: boolean }> = ({ item, compact }) => {
  const href = safeHref(item.liveUrl);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 min-h-[44px] ${compact ? 'px-1' : 'px-3 rounded-full border border-ui-line bg-white/70 hover:bg-white'} text-xs font-semibold text-ui-ink whitespace-nowrap`}
      data-testid="open-live"
    >
      Open live <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab): {item.title}</span>
    </a>
  );
};

const DateText: React.FC<{ item: PublishedItem; tab: PublishedTab }> = ({ item, tab }) => {
  const line = dateLine(item, tab);
  return (
    <span className="text-xs text-ui-muted" data-testid="item-date">
      {line.text} · <span className={line.late ? 'font-semibold text-[#8b2d2a]' : ''}>{line.late ? 'late' : 'on time'}</span>
    </span>
  );
};

/** One card: the same height on every card (4:5 picture, one meta line, a two-line title, date, actions). */
const Card: React.FC<{ item: PublishedItem; tab: PublishedTab; canOpen: boolean; onOpen: () => void; onEdit: () => void }> = ({ item, tab, canOpen, onOpen, onEdit }) => (
  <li className="glass-card rounded-ui-card flex flex-col min-w-0 h-full" data-testid="published-card">
    <button type="button" className="block w-full text-left rounded-t-ui-card" onClick={onOpen} aria-hidden="true" tabIndex={-1}>
      <Thumb item={item} />
    </button>
    <div className="flex flex-col gap-1.5 p-3 flex-1 min-w-0">
      <div className="flex items-center gap-1.5 min-w-0 overflow-hidden whitespace-nowrap text-[11px] font-semibold text-ui-text" data-testid="card-meta">
        <span className="shrink-0">{item.typeLabel || item.type}</span>
        <span className="text-ui-muted" aria-hidden="true">·</span>
        <CalendarMark calendar={item.calendar} name={item.calendarName} />
      </div>
      <h2 className="text-sm font-semibold leading-5 text-ui-ink break-words line-clamp-2 min-h-[2.5rem]">
        <button type="button" className="text-left hover:underline [@media(pointer:coarse)]:min-h-11" title={item.title} onClick={onOpen}>
          {item.title}
        </button>
      </h2>
      <DateText item={item} tab={tab} />
      <div className="mt-auto pt-1 flex items-center gap-2 min-h-[44px]">
        <OpenLive item={item} />
        <span className="flex-1" />
        <ItemMenu item={item} canOpen={canOpen} onEdit={onEdit} />
      </div>
    </div>
  </li>
);

const GRID = 'grid grid-cols-1 min-[560px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4';

const SkeletonCards: React.FC = () => (
  <ul className={GRID} role="status" aria-busy="true" aria-label="Loading" data-testid="published-skeleton">
    {Array.from({ length: 8 }).map((_, i) => (
      <li key={i} className="glass-card rounded-ui-card overflow-hidden">
        <div className="animate-pulse aspect-[4/5] bg-ui-ink/[0.06]" />
        <div className="p-3 space-y-2">
          <div className="animate-pulse h-3 w-1/2 rounded-full bg-ui-ink/[0.06]" />
          <div className="animate-pulse h-4 w-5/6 rounded-full bg-ui-ink/[0.06]" />
          <div className="animate-pulse h-3 w-2/3 rounded-full bg-ui-ink/[0.06]" />
          <div className="animate-pulse h-11 rounded-2xl bg-ui-ink/[0.04]" />
        </div>
      </li>
    ))}
  </ul>
);

/** The phone filter sheet (below 640px): month, calendar and type; changes apply at once. */
const FilterSheet: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);
  return (
    <div className="fixed inset-0 z-50 ui-scrim flex items-end" data-testid="filter-sheet">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Filters" className="relative w-full ui-drawer rounded-t-ui-panel p-4 pb-6 space-y-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-ui-ink">Filters</h2>
          <button type="button" className="ui-icon-btn h-11 w-11" aria-label="Close filters" onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
        <button type="button" className="ui-btn ui-btn-primary h-11 w-full" onClick={onClose} data-testid="filters-done">
          Done
        </button>
      </div>
    </div>
  );
};

/**
 * Published: what went live (Posted) and what was handed over (non-postable work completed), by
 * the report engine's Completed rule. A gallery of equal cards (no live embeds in the grid), or a
 * list; details in a side panel (?item=). Workers see only pieces they worked on (the API
 * decides). Nothing is sorted, grouped or counted by person.
 */
export const PublishedPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const f = useMemo(() => filtersFrom(params), [params]);
  const access = useAccess();
  const canOpen = OPEN_WORK.some((p) => access.can(p));
  const [editing, setEditing] = useState<{ id: string; title: string; liveUrl: string } | null>(null);
  const [sheet, setSheet] = useState(false);
  const [qDraft, setQDraft] = useState(f.q);
  const itemId = params.get('item');

  const apiQuery = useMemo(() => {
    const q = new URLSearchParams();
    q.set('tab', f.tab);
    q.set('month', f.month);
    for (const k of ['calendar', 'type', 'q'] as const) if (f[k]) q.set(k, f[k]);
    q.set('page', String(f.page));
    return q.toString();
  }, [f.tab, f.month, f.calendar, f.type, f.q, f.page]);

  const query = useQuery({
    queryKey: ['published', apiQuery],
    queryFn: async () => (await apiFetch<{ data: PublishedList }>(`/api/published?${apiQuery}`)).data,
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  /** Writes changes to the URL (a default or '' removes the key). Filter changes go back to page 1. */
  const update = (next: Partial<Record<keyof Filters | 'item', string>>, opts: { push?: boolean } = {}) => {
    const out = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      const isDefault =
        !v || (k === 'tab' && v === 'posted') || (k === 'view' && v === 'grid') || (k === 'month' && v === monthKeyInAppTz()) || (k === 'page' && v === '1');
      if (isDefault) out.delete(k);
      else out.set(k, String(v));
    }
    if (!('page' in next) && !('item' in next) && !('view' in next)) out.delete('page');
    setParams(out, { replace: !opts.push });
  };

  // Search is typed freely and written to the URL after a short pause.
  useEffect(() => setQDraft(f.q), [f.q]);
  useEffect(() => {
    if (qDraft.trim() === f.q) return;
    const t = setTimeout(() => update({ q: qDraft.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qDraft]);

  // The panel: opening pushes ?item= (Back closes it); closing goes back when we pushed it,
  // else (a shared link) just removes the parameter.
  const openedHere = useRef(false);
  const openItem = (id: string) => {
    openedHere.current = true;
    update({ item: id }, { push: true });
  };
  const closeItem = () => {
    if (openedHere.current) {
      openedHere.current = false;
      navigate(-1);
      return;
    }
    update({ item: '' });
  };
  useEffect(() => {
    if (!itemId) openedHere.current = false;
  }, [itemId]);

  const clearFilters = () => {
    setQDraft('');
    update({ calendar: '', type: '', q: '' });
  };

  const items = data?.items || [];
  const counts = data?.counts;
  const total = data?.total ?? 0;
  const firstLoad = query.isPending && !data;
  const typeOptions = data?.types || [];
  type ActiveKey = 'month' | 'calendar' | 'type' | 'q';
  const active: { key: ActiveKey; label: string }[] = [
    ...(f.month === 'all' ? [{ key: 'month' as const, label: 'All months' }] : []),
    ...(f.calendar ? [{ key: 'calendar' as const, label: calendarLabel(f.calendar) }] : []),
    ...(f.type ? [{ key: 'type' as const, label: typeOptions.find((t) => t.type === f.type)?.label || f.type }] : []),
    ...(f.q ? [{ key: 'q' as const, label: `"${f.q}"` }] : []),
  ];
  const removeFilter = (key: ActiveKey) => {
    if (key === 'q') setQDraft('');
    update({ [key]: '' });
  };
  const editItem = (item: { id: string; title: string; liveUrl: string }) => setEditing({ id: item.id, title: item.title, liveUrl: item.liveUrl });

  const monthControl = (
    <div className="flex items-center gap-1 min-w-0" role="group" aria-label="Month">
      <button type="button" className="ui-btn ui-btn-secondary h-11 w-11 p-0 justify-center" aria-label="Previous month" disabled={f.month === 'all'} onClick={() => update({ month: shiftMonth(f.month, -1) })} data-testid="month-prev">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <span className="text-sm font-semibold text-ui-ink px-1 min-w-[8.5rem] text-center" data-testid="month-label" aria-live="polite">
        {monthLabel(f.month)}
      </span>
      <button type="button" className="ui-btn ui-btn-secondary h-11 w-11 p-0 justify-center" aria-label="Next month" disabled={f.month === 'all'} onClick={() => update({ month: shiftMonth(f.month, 1) })} data-testid="month-next">
        <ChevronRight className="w-4 h-4" />
      </button>
      <button type="button" className="ui-btn ui-btn-secondary h-11 shrink-0" aria-pressed={f.month === 'all'} onClick={() => update({ month: f.month === 'all' ? '' : 'all' })} data-testid="month-all">
        {f.month === 'all' ? 'By month' : 'All'}
      </button>
    </div>
  );
  const calendarSelect = (
    <select aria-label="Calendar" className="ui-select h-11 w-full sm:w-48" value={f.calendar} onChange={(e) => update({ calendar: e.target.value })} data-testid="filter-calendar">
      <option value="">All calendars</option>
      {CALENDAR_LIST.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
      <option value={NO_CALENDAR}>No calendar</option>
    </select>
  );
  const typeSelect = (
    <select aria-label="Type" className="ui-select h-11 w-full sm:w-44" value={f.type} onChange={(e) => update({ type: e.target.value })} data-testid="filter-type">
      <option value="">All types</option>
      {f.type && !typeOptions.some((t) => t.type === f.type) && <option value={f.type}>{f.type}</option>}
      {typeOptions.map((t) => (
        <option key={t.type} value={t.type}>
          {t.label}
        </option>
      ))}
    </select>
  );
  const searchBox = (
    <div className="relative min-w-0 flex-1 sm:flex-none sm:w-56">
      <Search className="w-4 h-4 text-ui-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
      <input type="search" aria-label="Search topics" className="ui-input h-11 w-full pl-9" placeholder="Search topics" value={qDraft} onChange={(e) => setQDraft(e.target.value)} data-testid="filter-q" />
    </div>
  );

  let emptyText = '';
  if (data && !items.length) {
    const what = f.tab === 'posted' ? 'posted' : 'handed over';
    if (f.q) emptyText = `No results for "${f.q}"`;
    else if (f.calendar || f.type) emptyText = 'Nothing matches these filters';
    else emptyText = f.month === 'all' ? `Nothing ${what} yet` : `Nothing ${what} in ${monthLabel(f.month)}`;
  }

  return (
    <div className="space-y-4 sm:space-y-5 pb-12 max-w-[1400px] mx-auto w-full min-w-0" data-testid="published-page">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink">Published</h1>
          <p className="mt-1 text-[15px] text-ui-muted">What went live and what was handed over</p>
        </div>
        <div className="ui-tabs self-start sm:self-auto" role="group" aria-label="View">
          {(['grid', 'list'] as const).map((v) => (
            <button key={v} type="button" className={`ui-tab ${f.view === v ? 'is-active' : ''}`} aria-pressed={f.view === v} onClick={() => update({ view: v })} data-testid={`view-${v}`}>
              {v === 'grid' ? <LayoutGrid className="w-4 h-4" aria-hidden="true" /> : <ListIcon className="w-4 h-4" aria-hidden="true" />}
              {v === 'grid' ? 'Grid' : 'List'}
            </button>
          ))}
        </div>
      </header>

      <div className="glass-card p-3 sm:p-4 space-y-3 min-w-0" role="search" aria-label="Filter published work">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="ui-tabs max-w-full" role="tablist" aria-label="Posted or handed over">
            {(['posted', 'handed_over'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={f.tab === t}
                className={`ui-tab ${f.tab === t ? 'is-active' : ''}`}
                onClick={() => update({ tab: t, type: '' })}
                data-testid={`tab-${t}`}
              >
                {TAB_LABEL[t]}
                {counts && <span className="tabular-nums opacity-80">{t === 'posted' ? counts.posted : counts.handedOver}</span>}
              </button>
            ))}
          </div>
          {/* One compact row from 640px; a "Filters" sheet below it. */}
          <div className="hidden sm:flex flex-wrap items-center gap-2 min-w-0" data-testid="filter-row">
            {monthControl}
            {calendarSelect}
            {typeSelect}
            {searchBox}
          </div>
          <div className="flex sm:hidden items-center gap-2 w-full min-w-0">
            {searchBox}
            <button type="button" className="ui-btn ui-btn-secondary h-11 gap-1.5 shrink-0" onClick={() => setSheet(true)} data-testid="open-filters" aria-haspopup="dialog">
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              Filters
              {active.length > 0 && <span className="tabular-nums">({active.length})</span>}
            </button>
          </div>
        </div>
        {active.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Active filters" data-testid="active-filters">
            {active.map((a) => (
              <li key={a.key}>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[32px] rounded-full border border-ui-line bg-white/70 px-3 text-xs font-semibold text-ui-text"
                  onClick={() => removeFilter(a.key)}
                  aria-label={`Remove filter: ${a.label}`}
                >
                  {a.label}
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
            {active.some((a) => a.key !== 'month') && (
              <li>
                <button type="button" className="inline-flex items-center min-h-[44px] sm:min-h-[32px] px-2 text-xs font-semibold text-ui-ink underline underline-offset-2" onClick={clearFilters}>
                  Clear filters
                </button>
              </li>
            )}
          </ul>
        )}
        <p className="text-[13px] text-ui-muted pt-2 border-t border-ui-line" data-testid="published-summary" aria-live="polite">
          {firstLoad ? (
            'Loading…'
          ) : data ? (
            <>
              <span className="font-semibold text-ui-ink">
                {total} {f.tab === 'posted' ? 'posted' : 'handed over'}
              </span>
              <span className="sm:hidden"> · {monthLabel(f.month)}</span>
              {data.typeBreakdown.length > 0 && <> · {data.typeBreakdown.map(typeCountText).join(' · ')}</>}
            </>
          ) : null}
        </p>
      </div>

      {query.isError && (
        <div role="alert" className="status-tint status-changes rounded-ui-control px-3 py-2 text-sm flex flex-wrap items-center gap-3" data-testid="published-error">
          <span>{(query.error as Error)?.message || 'Could not load published work.'}</span>
          <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      )}

      {firstLoad && !query.isError && <SkeletonCards />}

      {data && !items.length && !query.isError && (
        <div className="glass-card p-10 text-center space-y-3" data-testid="published-empty">
          <p className="text-sm font-semibold text-ui-ink">{emptyText}</p>
          {(f.q || f.calendar || f.type) && (
            <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      )}

      {items.length > 0 && f.view === 'grid' && (
        <ul className={`${GRID} items-stretch transition-opacity ${query.isFetching ? 'opacity-70' : ''}`} aria-label={`${TAB_LABEL[f.tab]} work`} data-testid="published-grid">
          {items.map((item) => (
            <Card key={item.id} item={item} tab={f.tab} canOpen={canOpen} onOpen={() => openItem(item.id)} onEdit={() => editItem(item)} />
          ))}
        </ul>
      )}

      {items.length > 0 && f.view === 'list' && (
        <div className={`glass-card p-0 transition-opacity ${query.isFetching ? 'opacity-70' : ''}`} data-testid="published-list">
          <table className="w-full text-sm md:table-fixed">
            <thead className="hidden md:table-header-group text-left text-xs text-ui-muted">
              <tr className="border-b border-ui-line">
                <th scope="col" className="w-[76px] p-3 font-medium">
                  <span className="sr-only">Picture</span>
                </th>
                <th scope="col" className="p-3 font-medium">Title</th>
                <th scope="col" className="w-[120px] p-3 font-medium">Type</th>
                <th scope="col" className="w-[170px] p-3 font-medium">Calendar</th>
                <th scope="col" className="w-[190px] p-3 font-medium">Date</th>
                <th scope="col" className="w-[100px] p-3 font-medium">Platform</th>
                <th scope="col" className="w-[150px] p-3 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {items.map((item) => (
                <tr key={item.id} className="border-b border-ui-line last:border-0 grid grid-cols-[48px,1fr] gap-x-3 gap-y-1 p-3 md:table-row md:p-0" data-testid="published-row">
                  <td className="row-span-3 md:p-3 align-middle">
                    <Thumb item={item} size="row" />
                  </td>
                  <td className="min-w-0 md:p-3 align-middle">
                    <button type="button" className="text-left font-semibold text-ui-ink hover:underline line-clamp-2 break-words" onClick={() => openItem(item.id)} title={item.title}>
                      {item.title}
                    </button>
                    <span className="md:hidden block text-xs text-ui-muted truncate">
                      {item.typeLabel} · {item.calendarName}
                      {item.platform ? ` · ${PLATFORM_LABEL[item.platform]}` : ''}
                    </span>
                  </td>
                  <td className="hidden md:table-cell p-3 text-ui-text truncate align-middle">{item.typeLabel}</td>
                  <td className="hidden md:table-cell p-3 text-ui-text align-middle overflow-hidden">
                    <CalendarMark calendar={item.calendar} name={item.calendarName} />
                  </td>
                  <td className="md:p-3 align-middle">
                    <DateText item={item} tab={f.tab} />
                  </td>
                  <td className="hidden md:table-cell p-3 text-ui-text align-middle">{item.platform ? PLATFORM_LABEL[item.platform] : '—'}</td>
                  <td className="md:p-3 align-middle">
                    <div className="flex items-center md:justify-end gap-1 -ml-1 md:ml-0">
                      <OpenLive item={item} compact />
                      <ItemMenu item={item} canOpen={canOpen} onEdit={() => editItem(item)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.pages > 1 && (
        <nav className="flex items-center justify-center gap-2" aria-label="Pages">
          <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={f.page <= 1} onClick={() => update({ page: String(f.page - 1) })}>
            Previous
          </button>
          <span className="text-sm text-ui-muted">
            Page {data.page} of {data.pages}
          </span>
          <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={f.page >= data.pages} onClick={() => update({ page: String(f.page + 1) })}>
            Next
          </button>
        </nav>
      )}

      {sheet && (
        <FilterSheet onClose={() => setSheet(false)}>
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-ui-muted">Month</p>
              {monthControl}
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-ui-muted">Calendar</p>
              {calendarSelect}
            </div>
            <div className="space-y-1">
              <p className="text-[13px] font-medium text-ui-muted">Type</p>
              {typeSelect}
            </div>
          </div>
        </FilterSheet>
      )}

      {itemId && <PublishedPanel key={itemId} id={itemId} onClose={closeItem} onEdit={(d: PublishedDetail) => editItem(d)} />}
      {editing && (
        <EditLiveLinkDialog
          pieceId={editing.id}
          title={editing.title}
          currentUrl={editing.liveUrl}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await Promise.all([queryClient.invalidateQueries({ queryKey: ['published'] }), queryClient.invalidateQueries({ queryKey: ['published-item'] })]);
          }}
        />
      )}
    </div>
  );
};

export default PublishedPage;
