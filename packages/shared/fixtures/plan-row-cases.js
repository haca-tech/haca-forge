// Shared fixture: the nine creation rules (docs/CALENDAR_RULES_AUDIT.md), and the old checks that
// are now allowed, with the codes
// the one validator (@mmp/shared validatePlanRows) must give. Run by the API tests and by the web
// tests, so the browser and the API are checked against the same expectations.
// Today is fixed at 2026-11-30 (IST); the plan is December 2026.

export const TODAY = '2026-11-30';
export const NOW = '2026-11-30T12:00:00+05:30';
export const PERIOD = { startKey: '2026-12-01', endKey: '2026-12-31' };

const P = {
  sm: '64b000000000000000000001',
  smSales: '64b000000000000000000002',
  writer: '64b000000000000000000003',
  editor: '64b000000000000000000004',
  designer: '64b000000000000000000005',
  noRole: '64b000000000000000000006',
  gone: '64b000000000000000000007',
};
export const PEOPLE = P;

export const CONTEXT = {
  today: TODAY,
  now: NOW,
  period: PERIOD,
  calendar: 'sm',
  people: {
    [P.sm]: { name: 'Sana SM', status: 'active', role: 'sm_manager', jobRole: 'Social Media Manager' },
    [P.smSales]: { name: 'Sid Sales', status: 'active', role: 'sm_manager', jobRole: 'Social Media Manager' },
    [P.writer]: { name: 'Wendy Writer', status: 'active', role: 'executive', jobRole: 'Writer' },
    [P.editor]: { name: 'Vik Editor', status: 'active', role: 'executive', jobRole: 'Video Editor' },
    [P.designer]: { name: 'Gita Designer', status: 'active', role: 'executive', jobRole: 'Graphic Designer' },
    [P.noRole]: { name: 'Nora NoRole', status: 'active', role: 'executive', jobRole: '' },
    [P.gone]: { name: 'Gus Gone', status: 'suspended', role: 'executive', jobRole: 'Video Editor' },
  },
  ownable: {
    sm: { [P.sm]: ['Post'], [P.writer]: ['Script', 'Content'], [P.editor]: ['Edit'], [P.designer]: ['Design'], [P.noRole]: [] },
    sales: { [P.smSales]: ['Post'], [P.writer]: ['Script', 'Content'], [P.editor]: ['Edit'], [P.designer]: ['Design'] },
    other: { [P.writer]: ['Content'], [P.designer]: ['Design'] },
  },
  candidates: [
    { id: P.editor, name: 'Vik Editor', activeStepLimit: 1, steps: [{ status: 'Not Started', dueDate: '2026-12-18T12:00:00+05:30' }] },
  ],
};

/** A valid Static Post (Content -> Design -> Post), posting 20 Dec. */
const staticPost = (over = {}) => ({
  topic: 'Diwali offer',
  type: 'Static Post',
  postingDate: '2026-12-20',
  calendar: 'sm',
  postingOwnerId: P.sm,
  brief: 'Brief',
  stagePlan: [
    { stageKey: 'Content', ownerId: P.writer, dueDate: '2026-12-15', dueDateSource: 'auto' },
    { stageKey: 'Design', ownerId: P.designer, dueDate: '2026-12-18', dueDateSource: 'auto' },
    { stageKey: 'Post', ownerId: P.sm, dueDate: '2026-12-20', dueDateSource: 'auto' },
  ],
  ...over,
});
const reel = (over = {}) => ({
  topic: 'Campus tour',
  type: 'Reel',
  postingDate: '2026-12-30',
  calendar: 'sm',
  needsScript: false,
  needsShoot: false,
  sourceVideoLink: 'https://drive.google.com/file/d/abc/view',
  postingOwnerId: P.sm,
  brief: 'Brief',
  stagePlan: [
    { stageKey: 'Edit', ownerId: P.editor, dueDate: '2026-12-28', dueDateSource: 'auto' },
    { stageKey: 'Post', ownerId: P.sm, dueDate: '2026-12-30', dueDateSource: 'auto' },
  ],
  ...over,
});

/**
 * Each case: rows (and optional context changes); the expected error and warning codes, by field.
 * `errors` / `warnings` list [field, code] pairs, in any order; nothing else may appear.
 */
export const CASES = [
  { name: 'a valid row has no errors or warnings', rows: [staticPost()], errors: [], warnings: [] },
  {
    name: 'missing posting date, topic and type',
    rows: [{ topic: '', type: '', postingDate: '', stagePlan: [] }],
    errors: [['postingDate', 'MISSING_REQUIRED_FIELDS'], ['topic', 'MISSING_REQUIRED_FIELDS'], ['type', 'MISSING_REQUIRED_FIELDS']],
    warnings: [],
  },
  {
    name: 'no topic at submit (a brief is not required)',
    ctx: { isSubmitting: true },
    rows: [staticPost({ topic: '', brief: '' })],
    errors: [['topic', 'MISSING_REQUIRED_FIELDS']],
    warnings: [],
  },
  { name: 'unknown type', rows: [staticPost({ type: 'Hologram', stagePlan: [] })], errors: [['type', 'UNKNOWN_TYPE']], warnings: [] },
  {
    name: 'a past posting date is the one date error (its deadlines are not repeated)',
    rows: [staticPost({ postingDate: '2026-11-27', stagePlan: staticPost().stagePlan.map((s) => ({ ...s, dueDate: '2026-11-20' })) })],
    errors: [['postingDate', 'PAST_DATE']],
    warnings: [],
  },
  { name: 'today is allowed for the posting date and the deadlines', rows: [staticPost({ postingDate: TODAY, stagePlan: staticPost().stagePlan.map((s) => ({ ...s, dueDate: TODAY })) })], errors: [], warnings: [] },
  {
    name: 'a deadline set by hand in the past',
    rows: [staticPost({ stagePlan: [{ ...staticPost().stagePlan[0], dueDate: '2026-11-29', dueDateSource: 'manual' }, ...staticPost().stagePlan.slice(1)] })],
    errors: [['stages.Content.dueDate', 'PAST_DATE']],
    warnings: [],
  },
  {
    name: 'a step without a deadline',
    rows: [staticPost({ stagePlan: [{ ...staticPost().stagePlan[0], dueDate: null }, ...staticPost().stagePlan.slice(1)] })],
    errors: [['stages.Content.dueDate', 'MISSING_REQUIRED_FIELDS']],
    warnings: [],
  },
  {
    name: 'a deadline after the posting date is allowed',
    rows: [staticPost({ stagePlan: [staticPost().stagePlan[0], { ...staticPost().stagePlan[1], dueDate: '2026-12-21' }, staticPost().stagePlan[2]] })],
    errors: [],
    warnings: [],
  },
  {
    name: 'deadlines in any order, and on the same day, are allowed',
    rows: [
      staticPost({ stagePlan: [{ ...staticPost().stagePlan[0], dueDate: '2026-12-19' }, { ...staticPost().stagePlan[1], dueDate: '2026-12-16' }, staticPost().stagePlan[2]] }),
      staticPost({ topic: 'Equal dates', stagePlan: staticPost().stagePlan.map((s) => ({ ...s, dueDate: '2026-12-20' })) }),
    ],
    errors: [],
    warnings: [],
  },
  { name: 'duplicate row: the later one is marked on Topic', rows: [staticPost(), staticPost()], errors: [['topic', 'DUPLICATE_ROW']], warnings: [] },
  { name: 'edit-only reel without a source link is allowed', rows: [reel({ sourceVideoLink: '' })], errors: [], warnings: [] },
  { name: 'edit-only reel with a link that is not https', rows: [reel({ sourceVideoLink: 'http://example.com/x.mp4' })], errors: [['sourceVideoLink', 'MISSING_SOURCE_VIDEO']], warnings: [] },
  { name: 'edit-only reel with a Zoho link', rows: [reel({ sourceVideoLink: 'https://zoho.link/abc' })], errors: [], warnings: [] },
  {
    name: 'a step without an owner',
    rows: [staticPost({ stagePlan: [staticPost().stagePlan[0], { ...staticPost().stagePlan[1], ownerId: null }, staticPost().stagePlan[2]] })],
    errors: [['stages.Design.ownerId', 'MISSING_REQUIRED_FIELDS']],
    warnings: [],
  },
  {
    name: 'postable row without a posting owner',
    rows: [staticPost({ postingOwnerId: null, stagePlan: staticPost().stagePlan.slice(0, 2).concat([{ stageKey: 'Post', ownerId: null, dueDate: '2026-12-20' }]) })],
    errors: [['stages.Post.ownerId', 'MISSING_REQUIRED_FIELDS']],
    warnings: [],
  },
  {
    name: 'a calendar with no poster: the Post step may stay without an owner',
    rows: [staticPost({ calendar: 'other', postingOwnerId: null, stagePlan: staticPost().stagePlan.slice(0, 2).concat([{ stageKey: 'Post', ownerId: null, dueDate: '2026-12-20' }]) })],
    errors: [],
    warnings: [],
  },
  {
    name: 'posting owner who is not a poster on this calendar',
    rows: [staticPost({ postingOwnerId: P.smSales })],
    errors: [['stages.Post.ownerId', 'INVALID_STAGE_OWNER']],
    warnings: [],
  },
  {
    name: 'an owner who is nobody on the list',
    rows: [staticPost({ stagePlan: [{ ...staticPost().stagePlan[0], ownerId: '64b0000000000000000000ff' }, ...staticPost().stagePlan.slice(1)] })],
    errors: [['stages.Content.ownerId', 'INVALID_STAGE_OWNER']],
    warnings: [],
  },
  {
    name: 'stage owner with the wrong job role, without one, or not active',
    rows: [
      staticPost({ stagePlan: [{ ...staticPost().stagePlan[0], ownerId: P.editor }, ...staticPost().stagePlan.slice(1)] }),
      staticPost({ topic: 'No role', stagePlan: [{ ...staticPost().stagePlan[0], ownerId: P.noRole }, ...staticPost().stagePlan.slice(1)] }),
      reel({ stagePlan: [{ ...reel().stagePlan[0], ownerId: P.gone }, reel().stagePlan[1]] }),
    ],
    errors: [['stages.Content.ownerId', 'INVALID_STAGE_OWNER'], ['stages.Content.ownerId', 'INVALID_STAGE_OWNER'], ['stages.Edit.ownerId', 'INVALID_STAGE_OWNER']],
    warnings: [],
  },
  { name: 'posting date outside the plan month is allowed', rows: [staticPost({ postingDate: '2027-01-02' })], errors: [], warnings: [] },
  {
    name: 'a close posting date is allowed (no tight-schedule check)',
    rows: [staticPost({ postingDate: '2026-12-01', stagePlan: staticPost().stagePlan.map((s) => ({ ...s, dueDate: s.stageKey === 'Post' ? '2026-12-01' : '2026-11-30' })) })],
    errors: [],
    warnings: [],
  },
  {
    name: 'the last production step on the posting day is allowed',
    rows: [staticPost({ stagePlan: [staticPost().stagePlan[0], { ...staticPost().stagePlan[1], dueDate: '2026-12-20' }, staticPost().stagePlan[2]] })],
    errors: [],
    warnings: [],
  },
  {
    name: 'an owner over the active step limit is allowed, in an upload too',
    ctx: { batch: true },
    rows: [reel({ postingDate: '2026-12-22', stagePlan: [{ ...reel().stagePlan[0], dueDate: '2026-12-20' }, { ...reel().stagePlan[1], dueDate: '2026-12-22' }] })],
    errors: [],
    warnings: [],
  },
  {
    name: 'individual work has exactly one row; a submit needs rows',
    ctx: { isSubmitting: true, kind: 'individual' },
    rows: [staticPost(), staticPost({ topic: 'Second' })],
    errors: [['rows', 'INDIVIDUAL_PLAN_ROW_LIMIT']],
    warnings: [],
  },
  { name: 'submitting no rows', ctx: { isSubmitting: true }, rows: [], errors: [['rows', 'PLAN_EMPTY_ROWS']], warnings: [] },
];

/** [field, code] pairs of a validation result, sorted, for comparison. */
export const pairsOf = (list) => list.map((x) => [x.field, x.code]).sort((a, b) => (a.join() < b.join() ? -1 : 1));
