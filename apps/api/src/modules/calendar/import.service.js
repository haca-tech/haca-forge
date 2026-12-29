import ExcelJS from 'exceljs';
import { parsePriorityInput, WORKER_ROLE, effectiveStepsFor, pickOwner, withPlannedStep, BRAND } from '@mmp/shared';
import { ownableStepsFor, ownerPool } from '../workItems/ownerRule.js';
import {
  WORK_TYPES,
  normalizeWorkType,
  getPipelineForContent,
  calculateStageDueDate,
  isPostableWorkType,
  STAGE_DUE_OFFSETS,
  DELIVERABLE_TYPE_KEYS,
  PLAN_GRID_COLUMNS,
  PLAN_GRID_EXTRA_COLUMNS,
  PLAN_TEMPLATE_DETAIL_COLUMNS,
  deliverableTypeLabel,
  TURNAROUND_HELP,
  ROW_WORKFLOWS,
  ROW_WORKFLOW_LABELS,
  isNewPlanLayout,
  planGridColumnForHeader,
  matchGridOwner,
} from '@mmp/shared';
import { Person } from '../people/model.js';
import { WorkItem } from '../workItems/model.js';
import { logger } from '../../lib/logger.js';
import { ownerCandidates } from '../workload/service.js';
import { isSuperuser, ownerCandidateRoles } from '../../lib/roleAccess.js';

export const TEMPLATE_COLUMNS = [
  { header: 'Posting Date', key: 'postingDate', width: 16 },
  { header: 'Posting Time', key: 'postingTime', width: 14 },
  { header: 'Topic', key: 'topic', width: 35 },
  { header: 'Type', key: 'contentType', width: 22 },
  { header: 'Program or Event', key: 'programOrEvent', width: 25 },
  { header: 'Brief', key: 'brief', width: 35 },
  { header: 'Reference Link', key: 'referenceLink', width: 30 },
  { header: 'Priority', key: 'priority', width: 14 },
  { header: 'Posting Owner', key: 'postingOwner', width: 28 },
  { header: 'Content Owner', key: 'contentOwner', width: 28 },
  { header: 'Content Deadline', key: 'contentDeadline', width: 18 },
  { header: 'Script Owner', key: 'scriptOwner', width: 28 },
  { header: 'Script Deadline', key: 'scriptDeadline', width: 18 },
  { header: 'Needs Script', key: 'needsScript', width: 16 },
  { header: 'Needs Shoot', key: 'needsShoot', width: 16 },
  { header: 'Shoot Owner', key: 'shootOwner', width: 28 },
  { header: 'Shoot Deadline', key: 'shootDeadline', width: 18 },
  { header: 'Edit Owner', key: 'editOwner', width: 28 },
  { header: 'Edit Deadline', key: 'editDeadline', width: 18 },
  { header: 'Design Owner', key: 'designOwner', width: 28 },
  { header: 'Design Deadline', key: 'designDeadline', width: 18 },
  { header: 'Source Video Link', key: 'sourceVideoLink', width: 30 },
  { header: 'Remarks', key: 'remarks', width: 30 },
];

/**
 * Plan template. Default: the 18 Excel columns plus the optional Content Owner and
 * Design Owner columns, matched by exact name. `layout: 'legacy'` returns the older
 * 23-column file (owners by email), which uploads still accept.
 */
export async function generateExcelTemplate({ layout = 'grid' } = {}) {
  if (layout === 'legacy') return generateLegacyExcelTemplate();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = BRAND.name;
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Calendar Plan', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
  const allColumns = [...PLAN_GRID_COLUMNS, ...PLAN_GRID_EXTRA_COLUMNS, ...PLAN_TEMPLATE_DETAIL_COLUMNS];
  sheet.columns = allColumns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.key === 'topic' || c.key === 'remarks' ? 36 : c.key.endsWith('Owner') ? 24 : 16,
  }));

  const header = sheet.getRow(1);
  header.height = 30;
  header.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  allColumns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.font = { bold: true, color: { argb: c.editable ? 'FFFFFFFF' : 'FF0B0B0D' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.editable ? 'FF0B0B0D' : 'FFDDE2EB' } };
    if (!c.editable) cell.note = 'Filled by the app. Leave blank; anything typed here is ignored.';
    else if (c.optional) cell.note = c.help ? `Optional. ${c.help}` : 'Optional. Only for rows with this step (e.g. Static Post, Carousel Post).';
  });

  // Type dropdown: the 15 documented types by their names (the print type is "Print Poster"); Excel
  // words typed by hand are also accepted ("Poster" means Static Post, "Carousal" Carousel Post).
  const typeCol = allColumns.findIndex((c) => c.key === 'type') + 1;
  const workflowCol = allColumns.findIndex((c) => c.key === 'workflow') + 1;
  const workflowWords = ROW_WORKFLOWS.map((w) => ROW_WORKFLOW_LABELS[w]).join(',');
  for (let r = 2; r <= 300; r++) {
    sheet.getCell(r, typeCol).dataValidation = {
      type: 'list',
      allowBlank: true,
      showErrorMessage: false,
      formulae: [`"${DELIVERABLE_TYPE_KEYS.map(deliverableTypeLabel).join(',')}"`],
    };
    sheet.getCell(r, workflowCol).dataValidation = {
      type: 'list',
      allowBlank: true,
      showErrorMessage: false,
      formulae: [`"${workflowWords}"`],
    };
  }

  const help = workbook.addWorksheet('How to fill');
  help.columns = [{ width: 110 }];
  [
    'One row per post. Black headers are yours to fill; grey headers are filled by the app and ignored on upload.',
    'Posting Date: 2 Nov, 2026 or 16/11/2026 (day/month/year). A date like 02/11/2026 is accepted only when exactly one reading falls in the plan month.',
    `Type: ${DELIVERABLE_TYPE_KEYS.map(deliverableTypeLabel).join(', ')}. "Poster" typed by hand means Static Post (a social post); the printed poster is "Print Poster". "Carousal" means Carousel Post.`,
    'Owners: the person\'s exact name as it appears in the app. Leave blank to let the app suggest someone.',
    'Workflow (optional): which steps the row has. Reel: Full (Script, Shoot, Edit, Post), Shoot + Edit (Shoot, Edit, Post) or Edit only (Edit, Post). Static Post and Carousel Post: With content (Content, Design, Post) or Design only (Design, Post). Blank = Full for reels, With content for Static and Carousel posts. Other types have fixed steps; leave it blank.',
    'Edit only reels need a Source Video Link: an https link (Google Drive, Docs, Zoho, ...).',
    'Script Owner: the Script owner on reels, and the Content owner on design rows. The older Content Owner column is still read. Shoot/Edit owners apply to reels only; Design Owner applies to design rows.',
    'Optional columns after Remarks: Brief (blank = "Brief for <topic>"), Publish Time (24-hour, blank = 18:00), Priority (Normal or Urgent, blank = Normal) and Program / Event. Older templates without them still upload.',
    TURNAROUND_HELP,
  ].forEach((line) => help.addRow([line]));

  return workbook.xlsx.writeBuffer();
}

/** Older 23-column template (owners by email). */
async function generateLegacyExcelTemplate() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = BRAND.name;
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Calendar Plan');
  worksheet.columns = TEMPLATE_COLUMNS;

  // Header styling
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' }, // slate-800
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 28;

  // Add sample rows for guidance
  const today = new Date();
  const nextWeek = new Date(today.getTime() + 7 * 86400000);
  const twoWeeks = new Date(today.getTime() + 14 * 86400000);

  worksheet.addRow({
    postingDate: nextWeek.toISOString().slice(0, 10),
    postingTime: '18:00',
    topic: 'Alumni Success Story Reel - Sarah M.',
    contentType: 'Reel',
    programOrEvent: 'HACA Admissions',
    brief: 'Focus on transformation & placement',
    referenceLink: 'https://docs.google.com/document/d/sample-script',
    priority: 'Normal',
    postingOwner: 'smmanager@demo.haca.local',
    contentOwner: '',
    contentDeadline: '',
    scriptOwner: 'writer1@demo.haca.local',
    scriptDeadline: new Date(nextWeek.getTime() - 8 * 86400000).toISOString().slice(0, 10),
    needsScript: 'Yes',
    needsShoot: 'Yes',
    shootOwner: 'shooter@demo.haca.local',
    shootDeadline: new Date(nextWeek.getTime() - 5 * 86400000).toISOString().slice(0, 10),
    editOwner: 'editor1@demo.haca.local',
    editDeadline: new Date(nextWeek.getTime() - 2 * 86400000).toISOString().slice(0, 10),
    designOwner: '',
    designDeadline: '',
    sourceVideoLink: '',
    remarks: 'Approved concept',
  });

  worksheet.addRow({
    postingDate: twoWeeks.toISOString().slice(0, 10),
    postingTime: '18:00',
    topic: 'Admissions Open - Batch 14 Poster',
    contentType: 'Static Post',
    programOrEvent: 'Admissions Campaign',
    brief: 'Include scholarship deadline and eligibility',
    referenceLink: '',
    priority: 'Normal',
    postingOwner: 'smmanager@demo.haca.local',
    contentOwner: 'writer1@demo.haca.local',
    contentDeadline: new Date(twoWeeks.getTime() - 5 * 86400000).toISOString().slice(0, 10),
    scriptOwner: '',
    scriptDeadline: '',
    needsScript: 'No',
    needsShoot: 'No',
    shootOwner: '',
    shootDeadline: '',
    editOwner: '',
    editDeadline: '',
    designOwner: 'designer1@demo.haca.local',
    designDeadline: new Date(twoWeeks.getTime() - 2 * 86400000).toISOString().slice(0, 10),
    sourceVideoLink: '',
    remarks: 'Focus on visual branding',
  });

  return workbook.xlsx.writeBuffer();
}

/**
 * Normalizes boolean inputs from Excel/CSV (Yes/No, true/false, 1/0)
 */

/**
 * An .xlsx file is a zip ("PKexecutive (worker)"); anything else is read as CSV. The old check
 * ("a comma in the first 100 bytes") also matched zip bytes, so real Excel files were
 * read as CSV and came back empty.
 */
export function looksLikeCsv(buffer, mimetype = '') {
  const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
  if (isZip) return false;
  return (
    mimetype.includes('csv') ||
    mimetype.includes('text') ||
    buffer.toString('utf8', 0, 100).includes(',') ||
    buffer.toString('utf8', 0, 100).includes('Posting Date')
  );
}

/** Plain text for an ExcelJS cell value. Excel dates (UTC midnight) become YYYY-MM-DD. */
export function cellText(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    // A time-only Excel cell is a Date on Excel's day zero (30 Dec 1899): its time, not that day.
    if (val.getUTCFullYear() < 1900) return cellTime(val);
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) return val.richText.map((t) => t.text).join('');
    if (val.text !== undefined) return cellText(val.text);
    if (val.result !== undefined) return cellText(val.result);
    if (val.hyperlink) return String(val.hyperlink);
    return '';
  }
  return String(val);
}

/**
 * A publish-time cell as 'HH:mm'. ExcelJS gives Excel times as UTC Dates (and a plain number as the
 * fraction of a day), so the time is read in UTC: no IST shift. Text is passed on as written (the
 * shared parser turns anything that is not a time into 18:00).
 */
export function cellTime(val) {
  const pad = (n) => String(n).padStart(2, '0');
  if (val instanceof Date) return isNaN(val.getTime()) ? '' : `${pad(val.getUTCHours())}:${pad(val.getUTCMinutes())}`;
  if (typeof val === 'number' && val >= 0 && val < 1) {
    const minutes = Math.round(val * 24 * 60) % (24 * 60);
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }
  if (val && typeof val === 'object' && !Array.isArray(val) && val.result !== undefined) return cellTime(val.result);
  return cellText(val);
}

export const UNREADABLE_FILE_MESSAGE =
  "This file couldn't be read. Download a fresh template and copy your rows into it.";

/**
 * Read an uploaded Excel or CSV file. ExcelJS throws on files it can't parse (a broken zip,
 * or comment links written as absolute paths by some tools, e.g. openpyxl); that becomes a
 * 400 with a plain message, and the original error is logged.
 */
async function readWorkbook(buffer, mimetype = '') {
  const workbook = new ExcelJS.Workbook();
  const isCsv = looksLikeCsv(buffer, mimetype);
  try {
    if (isCsv) {
      const stream = new (await import('stream')).Readable();
      stream.push(buffer);
      stream.push(null);
      await workbook.csv.read(stream);
    } else {
      await workbook.xlsx.load(buffer);
    }
  } catch (err) {
    logger.warn({ err, bytes: buffer?.length, mimetype, format: isCsv ? 'csv' : 'xlsx' }, 'Plan upload: file could not be parsed');
    const error = new Error(UNREADABLE_FILE_MESSAGE);
    error.statusCode = 400;
    error.code = 'UNREADABLE_FILE';
    throw error;
  }
  return workbook;
}

async function loadFirstWorksheet(buffer, mimetype = '') {
  const workbook = await readWorkbook(buffer, mimetype);
  return workbook.worksheets[0] || null;
}

const LEGACY_OWNER_FIELDS = ['postingOwner', 'contentOwner', 'scriptOwner', 'shootOwner', 'editOwner', 'designOwner'];
const LEGACY_DEADLINE_STAGE = {
  contentDeadline: 'Content',
  scriptDeadline: 'Script',
  shootDeadline: 'Shoot',
  editDeadline: 'Edit',
  designDeadline: 'Design',
};

/** The field an older-layout (23-column) header holds, or null when the plan does not use it. */
function legacyFieldForHeader(header) {
  const val = String(header || '').trim().toLowerCase();
  if (val.includes('posting date') || val === 'date' || val.includes('publish date') || val.includes('needed-by')) return 'postingDate';
  else if (val.includes('posting time') || val === 'time' || val.includes('publish time')) return 'postingTime';
  else if (val.includes('topic') || val.includes('title')) return 'topic';
  else if (val === 'type' || val.includes('content type') || val.includes('format')) return 'contentType';
  else if (val.includes('program') || val.includes('event')) return 'programOrEvent';
  else if (val.includes('brief')) return 'brief';
  else if (val.includes('reference link') || val.includes('ref link')) return 'referenceLink';
  else if (val.includes('priority')) return 'priority';
  else if (val.includes('posting owner') || val.includes('post owner')) return 'postingOwner';
  // Step dates: "Script Done Date" and "Script Deadline" headers are both the step's deadline.
  else if (val.includes('content done')) return 'contentDeadline';
  else if (val.includes('script done')) return 'scriptDeadline';
  else if (val.includes('shoot done')) return 'shootDeadline';
  else if (val.includes('edit done')) return 'editDeadline';
  else if (val.includes('design done')) return 'designDeadline';
  else if (val.includes('content owner')) return 'contentOwner';
  else if (val.includes('content deadline')) return 'contentDeadline';
  else if (val.includes('script owner')) return 'scriptOwner';
  else if (val.includes('script deadline')) return 'scriptDeadline';
  else if (val.includes('needs script') || val === 'script') return 'needsScript';
  else if (val.includes('needs shoot') || val === 'shoot') return 'needsShoot';
  else if (val.includes('shoot owner')) return 'shootOwner';
  else if (val.includes('shoot deadline')) return 'shootDeadline';
  else if (val.includes('edit owner')) return 'editOwner';
  else if (val.includes('edit deadline')) return 'editDeadline';
  else if (val.includes('design owner')) return 'designOwner';
  else if (val.includes('design deadline')) return 'designDeadline';
  else if (val.includes('source video') || val.includes('video link')) return 'sourceVideoLink';
  else if (val.includes('content link') || val.includes('drive')) return 'contentLink';
  else if (val.includes('remark') || val.includes('note')) return 'remarks';
  return null;
}

/** Headers of an older-layout file that the plan does not use (listed after the upload). */
async function legacyUnusedColumns(buffer, mimetype = '') {
  const sheet = await loadFirstWorksheet(buffer, mimetype);
  if (!sheet) return [];
  const out = [];
  sheet.getRow(1).eachCell((cell) => {
    const h = cellText(cell.value).trim();
    if (h && !legacyFieldForHeader(h)) out.push(h);
  });
  return out;
}

/** Template columns that are not plan fields (progress, approval, publishing); step dates are used. */
const UNUSED_TEMPLATE_KEYS = new Set(
  PLAN_GRID_COLUMNS.filter((c) => !c.editable && !['scriptDoneDate', 'shootDoneDate', 'editDoneDate'].includes(c.key)).map((c) => c.key)
);

/**
 * Read an uploaded plan file into grid cell maps.
 * - New layout (18 Excel columns + optional Content/Design Owner): owners by exact name.
 * - Older 23-column layout: mapped onto the same cells; owner emails are kept in
 *   `<field>Email` so the caller can resolve them, and step deadlines go to `deadlines`.
 */
export async function parseBufferToGridInput(buffer, mimetype = '') {
  const sheet = await loadFirstWorksheet(buffer, mimetype);
  if (!sheet) return { layout: 'empty', rows: [] };
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col] = cellText(cell.value).trim();
  });

  if (isNewPlanLayout(headers.filter(Boolean))) {
    // The template's progress columns (status, approval, published, turnaround) are not plan
    // fields: like unknown headers they are listed as not used. Step dates are used (as deadlines).
    const keyByCol = headers.map((h) => {
      const key = h ? planGridColumnForHeader(h) : null;
      return key && !UNUSED_TEMPLATE_KEYS.has(key) ? key : null;
    });
    const unusedColumns = headers.filter((h, col) => h && !keyByCol[col]);
    const rows = [];
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const cells = {};
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        const key = keyByCol[col];
        const text = (key === 'publishTime' ? cellTime(cell.value) : cellText(cell.value)).trim();
        if (key && text) cells[key] = text;
      });
      if (Object.keys(cells).length) rows.push({ rowIndex: rowNumber, cells });
    });
    return { layout: 'grid', rows, unusedColumns };
  }

  const legacy = await parseBufferToRows(buffer, mimetype);
  const rows = legacy.map((r) => {
    const cells = {};
    const set = (k, v) => {
      const t = cellText(v).trim();
      if (t) cells[k] = t;
    };
    set('postingDate', r.postingDate);
    set('topic', r.topic);
    set('type', r.contentType);
    { const t = cellTime(r.postingTime).trim(); if (t) cells.publishTime = t; }
    set('programOrEvent', r.programOrEvent);
    set('brief', r.brief);
    set('referenceLink', r.referenceLink);
    set('priority', r.priority);
    set('sourceVideoLink', r.sourceVideoLink);
    set('contentLink', r.contentLink);
    set('remarks', r.remarks);
    if (r.needsScript !== undefined && cellText(r.needsScript).trim()) cells.needsScript = cellText(r.needsScript).trim();
    if (r.needsShoot !== undefined && cellText(r.needsShoot).trim()) cells.needsShoot = cellText(r.needsShoot).trim();
    for (const f of LEGACY_OWNER_FIELDS) {
      const v = cellText(r[f]).trim();
      if (!v) continue;
      if (v.includes('@')) cells[`${f}Email`] = v;
      else cells[f] = v;
    }
    const deadlines = {};
    for (const [f, stage] of Object.entries(LEGACY_DEADLINE_STAGE)) {
      const v = cellText(r[f]).trim();
      if (v) deadlines[stage] = v;
    }
    if (Object.keys(deadlines).length) cells.deadlines = deadlines;
    return { rowIndex: r.rowIndex, cells };
  });
  return { layout: 'legacy', rows, unusedColumns: await legacyUnusedColumns(buffer, mimetype) };
}

/**
 * Parses buffer (Excel or CSV) into raw row objects
 */
export async function parseBufferToRows(buffer, mimetype = '') {
  const worksheet = await loadFirstWorksheet(buffer, mimetype);
  if (!worksheet) return [];

  const rows = [];
  let headerMap = {};

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) {
      // Map column headers
      row.eachCell((cell, colNumber) => {
        const field = legacyFieldForHeader(cell.value);
        if (field) headerMap[colNumber] = field;
      });
      return;
    }

    const rowData = {};
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const field = headerMap[colNumber];
      if (field) {
        let val = cell.value;
        if (val && typeof val === 'object' && val.text) val = val.text;
        if (val && typeof val === 'object' && val.result !== undefined) val = val.result;
        rowData[field] = val;
      }
    });

    if (Object.keys(rowData).length > 0) {
      rows.push({
        rowIndex: rowNumber,
        ...rowData,
      });
    }
  });

  return rows;
}
