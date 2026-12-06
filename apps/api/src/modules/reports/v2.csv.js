import { getCalendarDefinition, reportExportFileName } from '@mmp/shared';

/**
 * The report CSV (R5): one row per work of the export, UTF-8 with a byte-order mark (so Excel reads
 * Malayalam and other scripts), every cell quoted when needed, and cells that a spreadsheet would
 * run as a formula (starting with = + - @, a tab or a carriage return) prefixed with '.
 */
export const CSV_COLUMNS = [
  'Topic',
  'Type',
  'Calendar',
  'Publish date',
  'Status',
  'Completed date',
  'Days late/overdue',
  'Stuck at step',
  'Step owner',
  'Root cause',
  'Delay reason category',
  'Delay reason note',
  'Caused by',
  'Reworks',
];

export const BOM = '\uFEFF';

export function csvCell(value) {
  let v = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const STATE_TEXT = {
  blocked: 'blocked',
  paused: 'paused',
  locked: 'locked',
  waiting_approval: 'waiting for approval',
  changes_requested: 'changes requested',
  not_started_overdue: 'not started, overdue',
  in_progress_overdue: 'in progress, overdue',
};

/** Who the delay traces back to: the late step's owner, the approvers, or the plan approval. */
export function causedByText(cause) {
  if (!cause) return '';
  if (cause.kind === 'plan_approval') return 'Late plan approval';
  if (cause.kind === 'approval_wait') return cause.approverName || (cause.approverNames || []).join(', ');
  return cause.ownerName || '';
}

export function reportCsv(data) {
  const lines = [CSV_COLUMNS.map(csvCell).join(',')];
  for (const w of data.works.items) {
    const cause = data.causes?.get(w.id) || null;
    const days = Math.max(w.daysLate || 0, w.daysOverdue || 0);
    const stuck = w.current ? `${w.current.stageKey}${STATE_TEXT[w.current.state] ? ` (${STATE_TEXT[w.current.state]})` : ''}` : '';
    lines.push(
      [
        w.topic,
        w.contentType,
        w.calendarName,
        w.publishDate || '',
        w.bucketLabel,
        w.completedDate || '',
        days ? String(days) : '',
        stuck,
        w.current?.ownerName || '',
        w.rootCause || '',
        cause?.delayReason?.category || '',
        cause?.delayReason?.note || '',
        causedByText(cause),
        String(w.reworks || 0),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

export function reportFileName(data, ext = 'csv') {
  const calendar = data.filters.calendar === 'all' ? 'All calendars' : getCalendarDefinition(data.filters.calendar)?.name || data.filters.calendar;
  return reportExportFileName({ periodLabel: data.period.label, calendarName: calendar, personName: data.filters.person === 'all' ? null : data.filters.personName }, ext);
}

/** Content-Disposition with an ASCII fallback and the exact UTF-8 name (RFC 6266 / 5987). */
export function attachmentHeader(fileName) {
  const ascii = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
