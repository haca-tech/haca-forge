// The nine creation rules (docs/CALENDAR_RULES_AUDIT.md): the only checks that can mark a row red.
// Each rule: a valid and an invalid row, the exact message, and the cell it shows on. Then cases A
// to J, typed and pasted (with "Done Date" and "Deadline" headers), with the same result.
import { describe, it, expect } from 'vitest';
import { parseClipboardTsv, pastedRowsToCells, PLAN_ROW_MESSAGES as M } from '@mmp/shared';
import { checkWorkingRows, checkSavedRows } from '../liveCheck';
import type { GridCellInput, GridPerson, GridRow, RuleContext } from '../types';

const TODAY = '2026-12-29';
const people: GridPerson[] = [
  { _id: 'p-writer', name: 'Asha Writer', role: 'executive', workPreferences: ['Script', 'Content'] },
  { _id: 'p-shoot', name: 'Kiran Shoot', role: 'executive', workPreferences: ['Shoot'] },
  { _id: 'p-editor', name: 'Ravi Editor', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-designer', name: 'Dia Designer', role: 'executive', workPreferences: ['Design'] },
  { _id: 'p-sm', name: 'Sana SM', role: 'sm_manager', workPreferences: ['Post'] },
  { _id: 'p-all', name: 'Omni Allrounder', role: 'executive', workPreferences: ['Script', 'Shoot', 'Edit', 'Post'] },
  { _id: 'p-twin1', name: 'Sam Same', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-twin2', name: 'Sam Same', role: 'executive', workPreferences: ['Edit'] },
];
const ctxFor = (over: Partial<RuleContext> = {}): RuleContext => ({
  today: TODAY,
  people: {
    ...Object.fromEntries(people.map((p) => [p._id, { name: p.name, status: 'active', role: p.role, jobRole: '', workPreferences: [] }])),
    'p-gone': { name: 'Gus Gone', status: 'suspended', role: 'executive', jobRole: '', workPreferences: [] },
  },
  ownable: {
    sm: {
      'p-writer': ['Script', 'Content'],
      'p-shoot': ['Shoot'],
      'p-editor': ['Edit'],
      'p-designer': ['Design'],
      'p-sm': ['Post'],
      'p-all': ['Script', 'Shoot', 'Edit', 'Post'],
      'p-twin1': ['Edit'],
      'p-twin2': ['Edit'],
      'p-gone': ['Edit'],
    },
    nobodyPosts: { 'p-writer': ['Script', 'Content'], 'p-designer': ['Design'] },
  },
  candidates: people.map((p) => ({ id: p._id, name: p.name, role: p.role, workPreferences: [], steps: [] })),
  ...over,
} as RuleContext);

const check = (cells: GridCellInput[], opts: { calendar?: string; month?: string; ctx?: RuleContext } = {}) => {
  const out = checkWorkingRows({
    rows: cells.map((c, i) => ({ key: `k${i}`, cells: c })),
    saved: [],
    people,
    ruleContext: opts.ctx || ctxFor(),
    month: opts.month || '2027-01',
    calendar: opts.calendar || 'sm',
  });
  return cells.map((_, i) => out[`k${i}`]);
};
const one = (cells: GridCellInput, opts?: Parameters<typeof check>[1]) => check([cells], opts)[0];
const reel = (over: GridCellInput = {}): GridCellInput => ({ postingDate: '2027-01-20', topic: 'Campus tour', type: 'Reel', ...over });

describe('Rule 1: the posting date is selected and real', () => {
  it('valid', () => expect(one(reel()).errors).toEqual({}));
  it('empty or not a date: "Select a valid posting date." on Posting Date', () => {
    expect(one(reel({ postingDate: '' })).errors).toEqual({ postingDate: [M.postingDate] });
    expect(one(reel({ postingDate: 'someday' })).errors).toEqual({ postingDate: [M.postingDate] });
    expect(M.postingDate).toBe('Select a valid posting date.');
  });
});

describe('Rule 2: the posting date is not in the past (today is allowed, India time)', () => {
  it('today is valid', () => expect(one(reel({ postingDate: TODAY })).errors).toEqual({}));
  it('yesterday: "The posting date is in the past." on Posting Date, and the deadlines are not repeated', () => {
    const r = one(reel({ postingDate: '2026-12-28', deadlines: { Edit: '2026-12-27' } }), { month: '2026-12' });
    expect(r.errors).toEqual({ postingDate: ['The posting date is in the past.'] });
    expect(r.status).toBe('fix');
  });
});

describe('Rule 3: the topic is filled in', () => {
  it('valid', () => expect(one(reel({ topic: 'x' })).errors).toEqual({}));
  it('empty: "Enter a topic." on Topic', () => expect(one(reel({ topic: '  ' })).errors).toEqual({ topic: ['Enter a topic.'] }));
});

describe('Rule 4: the type is selected from the list; "Other" needs a step', () => {
  it('valid', () => expect(one(reel({ type: 'Static Post' })).errors).toEqual({}));
  it('empty or unknown: "Select a type." on Type', () => {
    expect(one(reel({ type: '' })).errors).toEqual({ type: ['Select a type.'] });
    expect(one(reel({ type: 'Hologram' })).errors).toEqual({ type: ['Select a type.'] });
  });
  it('"Other" with no step: "Select at least one step." on Workflow; with one step it is valid', () => {
    expect(one(reel({ type: 'Other', customStages: [] })).errors).toEqual({ workflow: ['Select at least one step.'] });
    expect(one(reel({ type: 'Other', customStages: ['Design'] })).errors).toEqual({});
  });
});

describe('Rule 5: the workflow fits the type', () => {
  it('valid', () => expect(one(reel({ workflow: 'edit_only' })).errors).toEqual({}));
  it('a workflow the type does not have: "Select a workflow for this type." on Workflow', () => {
    expect(one(reel({ workflow: 'banana' })).errors).toEqual({ workflow: ['Select a workflow for this type.'] });
  });
});

describe('Rule 6: every step has an owner (empty ones are filled first)', () => {
  it('empty owners are filled automatically: valid', () => {
    const r = one(reel());
    expect(r.errors).toEqual({});
    expect(r.preview?.ownerIds).toEqual({ Script: 'p-writer', Shoot: 'p-shoot', Edit: expect.any(String), Post: expect.any(String) });
  });
  it('someone on the calendar can own the step but none could be filled in: "Select an owner for Shoot." on Shoot Owner', () => {
    const ctx = ctxFor();
    ctx.candidates = ctx.candidates.filter((c) => c.id !== 'p-shoot' && c.id !== 'p-all');
    expect(one(reel(), { ctx }).errors).toEqual({ shootOwner: ['Select an owner for Shoot.'] });
  });
  it('nobody on the calendar can own the step: allowed, no message (it waits for an owner)', () => {
    const ctx = ctxFor();
    delete (ctx.ownable.sm as Record<string, string[]>)['p-shoot'];
    delete (ctx.ownable.sm as Record<string, string[]>)['p-all'];
    expect(one(reel(), { ctx }).errors).toEqual({});
  });
  it('nobody can post on this calendar: allowed, no message', () => {
    expect(one(reel({ type: 'Static Post' }), { calendar: 'nobodyPosts' }).errors).toEqual({});
  });
});

describe('Rule 7: the owner is one active worker', () => {
  it('valid by name and by id', () => {
    expect(one(reel({ editOwner: 'Ravi Editor' })).errors).toEqual({});
    expect(one(reel({ editOwnerId: 'p-editor' })).errors).toEqual({});
  });
  it('not active: "Gus Gone is not an active worker. Select someone else." on Edit Owner', () => {
    expect(one(reel({ editOwnerId: 'p-gone' })).errors).toEqual({ editOwner: ['Gus Gone is not an active worker. Select someone else.'] });
  });
  it('a name nobody has, or two people share: "Select the owner from the list." on Edit Owner', () => {
    expect(one(reel({ editOwner: 'Nobody Known' })).errors).toEqual({ editOwner: ['Select the owner from the list.'] });
    expect(one(reel({ editOwner: 'Sam Same' })).errors).toEqual({ editOwner: ['Select the owner from the list.'] });
  });
  it('an owner for a step the row does not have is ignored', () => {
    const r = one(reel({ type: 'Static Post', shootOwner: 'Nobody Known', editOwnerId: 'p-gone', deadlines: { Shoot: 'bad' } }));
    expect(r.errors).toEqual({});
    expect(r.preview?.stages).toEqual(['Content', 'Design', 'Post']);
  });
});

describe('Rule 8: every step has a real deadline (empty ones are filled first)', () => {
  it('empty deadlines are filled automatically: valid', () => {
    const r = one(reel());
    expect(r.errors).toEqual({});
    expect(Object.values(r.preview!.deadlines).every(Boolean)).toBe(true);
  });
  it('not a date: "Select a valid deadline for Edit." on Edit Deadline', () => {
    expect(one(reel({ deadlines: { Edit: '45/99/2027' } })).errors).toEqual({ 'deadline.Edit': ['Select a valid deadline for Edit.'] });
  });
});

describe('Rule 9: a step deadline is not in the past', () => {
  it('today is valid', () => expect(one(reel({ deadlines: { Script: TODAY } })).errors).toEqual({}));
  it('yesterday: "The Script deadline is in the past." on Script Deadline', () => {
    expect(one(reel({ deadlines: { Script: '2026-12-28' } })).errors).toEqual({ 'deadline.Script': ['The Script deadline is in the past.'] });
  });
});

describe('Not checked any more', () => {
  it('publish time: empty or not a time becomes 18:00; priority: unknown becomes Normal; no message', () => {
    expect(one(reel({ publishTime: 'soon', priority: 'Mega' })).errors).toEqual({});
  });
  it('no warnings at all: status is Ready or Needs fixes', () => {
    const r = one(reel({ postingDate: TODAY, deadlines: { Script: TODAY, Shoot: TODAY, Edit: TODAY } }));
    expect(r.warnings).toEqual([]);
    expect(r.status).toBe('ready');
  });
  it('a red row always has a message: status is "fix" exactly when errors has one', () => {
    const rows = [reel({ topic: '' }), reel({ type: 'Nope' }), reel({ postingDate: 'x' }), reel(), reel({ deadlines: { Edit: 'x' } }), reel({ editOwner: 'zzz' })];
    for (const r of check(rows)) {
      expect(r.status === 'fix').toBe(Object.values(r.errors).some((m) => m.length > 0));
    }
  });
});

// ── Cases A to J ─────────────────────────────────────────────────────────────────────────────
type Case = { name: string; type: string; posting: string; steps: Record<string, string>; workflow?: string; month?: string; expect: Record<string, string[]> };
const CASES: Case[] = [
  { name: 'A: Script 1 Jan, Shoot 2 Jan, Edit 3 Jan (Sunday), Post 4 Jan', type: 'Reel', posting: '2027-01-04', steps: { Script: '2027-01-01', Shoot: '2027-01-02', Edit: '2027-01-03' }, expect: {} },
  { name: 'B: all steps and the posting on the same day', type: 'Reel', posting: '2027-01-04', steps: { Script: '2027-01-04', Shoot: '2027-01-04', Edit: '2027-01-04' }, expect: {} },
  { name: 'C: Script and Shoot the same day, Edit the next day, Post the day after', type: 'Reel', posting: '2027-01-06', steps: { Script: '2027-01-04', Shoot: '2027-01-04', Edit: '2027-01-05' }, expect: {} },
  { name: 'D1: posting today', type: 'Reel', posting: '2026-12-29', steps: {}, month: '2026-12', expect: {} },
  { name: 'D2: posting tomorrow', type: 'Reel', posting: '2026-12-30', steps: {}, month: '2026-12', expect: {} },
  { name: 'E: posting date in the past', type: 'Reel', posting: '2026-12-20', steps: { Script: '2026-12-10', Shoot: '2026-12-11', Edit: '2026-12-12' }, month: '2026-12', expect: { postingDate: ['The posting date is in the past.'] } },
  { name: 'F: steps in the previous month, posting in this month', type: 'Reel', posting: '2027-01-03', steps: { Script: '2026-12-30', Shoot: '2026-12-31', Edit: '2027-01-02' }, expect: {} },
  { name: 'G: Shoot before Script', type: 'Reel', posting: '2027-01-10', steps: { Script: '2027-01-05', Shoot: '2027-01-03', Edit: '2027-01-08' }, expect: {} },
  { name: 'H1: Static Post with content, on consecutive days', type: 'Static Post', posting: '2027-01-07', steps: { Content: '2027-01-05', Design: '2027-01-06' }, expect: {} },
  { name: 'H2: Static Post, design only, on consecutive days', type: 'Static Post', workflow: 'design_only', posting: '2027-01-07', steps: { Design: '2027-01-06' }, expect: {} },
];

/** The same row as typed in the grid (cells, deadlines by step). */
const typed = (c: Case): GridCellInput => ({ postingDate: c.posting, topic: c.name, type: c.type, ...(c.workflow ? { workflow: c.workflow } : {}), ...(Object.keys(c.steps).length ? { deadlines: c.steps } : {}) });
/** The same row pasted from Excel, with the template's "Done Date" headers or "Deadline" headers. */
const pasted = (c: Case, headers: 'done' | 'deadline'): GridCellInput => {
  const word = headers === 'done' ? 'Done Date' : 'Deadline';
  // Script / Content in one column, Edit / Design in another (the template's columns).
  const script = c.steps.Script || c.steps.Content || '';
  const edit = c.steps.Edit || c.steps.Design || '';
  const head = ['Posting Date', 'Topic', 'Type', 'Workflow', `Script ${word}`, `Shoot ${word}`, `Edit ${word}`];
  const row = [c.posting, c.name, c.type, c.workflow ? (c.workflow === 'design_only' ? 'Design only' : c.workflow) : '', script, c.steps.Shoot || '', edit];
  const { cells } = pastedRowsToCells(parseClipboardTsv(`${head.join('\t')}\r\n${row.join('\t')}`), 'postingDate');
  return cells[0] as GridCellInput;
};

describe('Cases A to J: typed, pasted with "Done Date" headers and with "Deadline" headers give the same result', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const month = c.month || '2027-01';
      const results = [typed(c), pasted(c, 'done'), pasted(c, 'deadline')].map((cells) => one(cells, { month }));
      for (const r of results) {
        expect(r.errors).toEqual(c.expect);
        expect(r.status).toBe(Object.keys(c.expect).length ? 'fix' : 'ready');
      }
      // Dates from the file or typed by hand are kept exactly (never replaced by automatic ones).
      if (!Object.keys(c.expect).length) {
        for (const r of results) for (const [st, d] of Object.entries(c.steps)) expect(r.preview!.deadlines[st]).toBe(d);
      }
    });
  }

  it('I: owners empty are filled; one person for every step they can own; a busy owner is fine', () => {
    expect(one(typed(CASES[0])).errors).toEqual({});
    const allOne = { ...typed(CASES[0]), scriptOwnerId: 'p-all', shootOwnerId: 'p-all', editOwnerId: 'p-all', postingOwnerId: 'p-all' };
    expect(one(allOne).errors).toEqual({});
    const busy = ctxFor();
    busy.candidates = (busy.candidates || []).map((c) => (c.id === 'p-editor' ? { ...c, activeStepLimit: 1, steps: Array.from({ length: 9 }, () => ({ status: 'Not Started', dueDate: '2027-01-03T12:00:00+05:30' })) } : c)) as never;
    expect(one({ ...typed(CASES[0]), editOwnerId: 'p-editor' }, { ctx: busy }).errors).toEqual({});
  });
});

describe('Saved draft and sent-back rows are checked like Submit will check them', () => {
  const saved = (over: Partial<GridRow>): GridRow =>
    ({
      rowId: 'r1', rowStatus: 'draft', editable: true, postingDate: '2027-01-04', topic: 'Saved', type: 'Reel', needsScript: true, needsShoot: true, needsContent: true,
      stages: ['Script', 'Shoot', 'Edit', 'Post'], pipeline: 'reel_a', sourceVideoLink: '',
      ownerIds: { Script: 'p-writer', Shoot: 'p-shoot', Edit: 'p-editor', Post: 'p-sm' },
      stepDeadlines: { Script: '2027-01-01', Shoot: '2027-01-02', Edit: '2027-01-03', Post: '2027-01-04' },
      ownerSources: { Script: { owner: 'manual', deadline: 'manual' }, Shoot: { owner: 'manual', deadline: 'manual' }, Edit: { owner: 'manual', deadline: 'manual' }, Post: { owner: 'manual', deadline: 'manual' } },
      ...over,
    }) as GridRow;
  const run = (rows: GridRow[]) => checkSavedRows({ rows, ruleContext: ctxFor(), month: '2027-01', calendar: 'sm' });

  it('case A saved: no message', () => expect(run([saved({})])).toEqual({}));
  it('a passed hand-set deadline shows on its cell; an automatic one is spread again (no message)', () => {
    expect(run([saved({ stepDeadlines: { Script: '2026-12-20', Shoot: '2027-01-02', Edit: '2027-01-03', Post: '2027-01-04' } })])).toEqual({ r1: { 'deadline.Script': ['The Script deadline is in the past.'] } });
    const auto = saved({ stepDeadlines: { Script: '2026-12-20', Shoot: '2027-01-02', Edit: '2027-01-03', Post: '2027-01-04' }, ownerSources: { Script: { owner: 'manual', deadline: 'auto' } } as GridRow['ownerSources'] });
    expect(run([auto])).toEqual({});
  });
  it('rows already submitted or approved are not checked', () => {
    expect(run([saved({ rowStatus: 'submitted', postingDate: '2026-12-01' }), saved({ rowId: 'r2', rowStatus: 'approved', postingDate: '2026-12-01' })])).toEqual({});
  });
  it('an inactive owner on a sent-back row', () => {
    expect(run([saved({ rowStatus: 'changes_requested', ownerIds: { Script: 'p-writer', Shoot: 'p-shoot', Edit: 'p-gone', Post: 'p-sm' } })])).toEqual({ r1: { editOwner: ['Gus Gone is not an active worker. Select someone else.'] } });
  });
});

describe('Rule 10: not a duplicate (same posting date, topic and type) of another row in the plan', () => {
  const savedRow = (over: Partial<GridRow>): GridRow =>
    ({
      rowId: 's1', rowStatus: 'approved', editable: true, postingDate: '2027-01-20', topic: 'Campus tour', type: 'Reel', needsScript: true, needsShoot: true, needsContent: true,
      stages: ['Script', 'Shoot', 'Edit', 'Post'], pipeline: 'reel_a', sourceVideoLink: '', ownerIds: { Script: 'p-writer', Shoot: 'p-shoot', Edit: 'p-editor', Post: 'p-sm' },
      stepDeadlines: { Script: '2027-01-17', Shoot: '2027-01-18', Edit: '2027-01-19', Post: '2027-01-20' }, ownerSources: {},
      ...over,
    }) as GridRow;
  const live = (cells: GridCellInput[], saved: GridRow[] = [], gridRowOf?: (k: string) => number | undefined) =>
    checkWorkingRows({ rows: cells.map((c, i) => ({ key: `k${i}`, cells: c })), saved, people, ruleContext: ctxFor(), month: '2027-01', calendar: 'sm', gridRowOf });

  it('the later of two equal rows: "This is a duplicate of row 1." on Topic; the first stays valid', () => {
    const out = live([reel(), reel({ topic: '  campus TOUR ' })]);
    expect(out.k0.errors).toEqual({});
    expect(out.k1.errors).toEqual({ topic: ['This is a duplicate of row 1.'] });
    expect(out.k1.status).toBe('fix');
    expect(M.duplicate(1)).toBe('This is a duplicate of row 1.');
  });
  it('another date, topic or type is not a duplicate', () => {
    const out = live([reel(), reel({ postingDate: '2027-01-21' }), reel({ topic: 'Campus tour 2' }), reel({ type: 'Static Post' })]);
    expect(Object.values(out).map((r) => r.errors)).toEqual([{}, {}, {}, {}]);
  });
  it('a new row equal to a saved row (any status) names that row by its grid number', () => {
    const out = live([reel()], [savedRow({ rowId: 'a', topic: 'Other' }), savedRow({ rowId: 'b' })], (k) => ({ a: 1, b: 2, k0: 3 })[k as 'a']);
    expect(out.k0.errors).toEqual({ topic: ['This is a duplicate of row 2.'] });
  });
  it('fixing the topic clears it at once', () => {
    expect(live([reel(), reel({ topic: 'Campus tour, part 2' })]).k1.errors).toEqual({});
  });
  it('saved draft rows: the later one is marked, an approved earlier row counts, submitted rows are not marked', () => {
    const run = (rows: GridRow[]) => checkSavedRows({ rows, ruleContext: ctxFor(), month: '2027-01', calendar: 'sm' });
    expect(run([savedRow({ rowId: 'a' }), savedRow({ rowId: 'b', rowStatus: 'draft' })])).toEqual({ b: { topic: ['This is a duplicate of row 1.'] } });
    expect(run([savedRow({ rowId: 'a', rowStatus: 'draft' }), savedRow({ rowId: 'b', rowStatus: 'submitted' })])).toEqual({});
  });
  it('pasting the same rows twice: every row of the second paste is marked', () => {
    const tsv = 'Posting Date\tTopic\tType\r\n20 Jan, 2027\tCampus tour\tReel\r\n21 Jan, 2027\tLab visit\tStatic Post';
    const cells = pastedRowsToCells(parseClipboardTsv(tsv), 'postingDate').cells as GridCellInput[];
    const out = live([...cells, ...cells]);
    expect(Object.values(out).map((r) => r.errors)).toEqual([{}, {}, { topic: ['This is a duplicate of row 1.'] }, { topic: ['This is a duplicate of row 2.'] }]);
  });
});
