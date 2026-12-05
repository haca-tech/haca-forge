// Reports engine (R1): the shared definitions (@mmp/shared reports.ts), pure, with a fixed "now".
// Part of the date run (npm run test:dates): TZ=UTC and TZ=Asia/Kolkata, and CLOCK_SHIFT_DAYS=60.
import { describe, it, expect } from 'vitest';
import {
  REPORT_STATUS_BUCKETS,
  STUCK_WAIT_DAYS,
  addDaysKey,
  completionOf,
  isDayKey,
  isStuck,
  isoWeekOf,
  periodRange,
  rootCause,
  statusBucketOf,
  stepLateDays,
  stepOverdueDays,
  stepUpstream,
  stuckAt,
  summarize,
  upstreamDelay,
  arrivedLateDelay,
  workTimeline,
} from '@mmp/shared';

const TODAY = '2034-05-20';
// 11:30 IST on 20 May 2034.
const NOW = new Date('2034-05-20T06:00:00Z');
const k = (n) => addDaysKey(TODAY, n);
const stamp = (n) => new Date(`${k(n)}T06:00:00Z`);
const tz = process.env.TZ || 'unset';

let seq = 0;
const step = (rowId, stageKey, order, f = {}) => ({
  id: `s${++seq}`, rowId, stageKey, stageOrder: order, status: 'Not Started', ownerId: `o-${stageKey}`, ownerName: `${stageKey} Owner`, ...f,
});
const row = (id, f = {}) => ({ id, topic: id, contentType: 'Reel', calendar: 'sm', rowStatus: 'approved', postingDate: k(0), ...f });

describe(`Periods (TZ=${tz})`, () => {
  it('week: Monday to Sunday (IST days), label with the ISO week, prev and next', () => {
    const p = periodRange('week', '2034-05-20'); // a Saturday
    expect([p.start, p.end]).toEqual(['2034-05-15', '2034-05-21']);
    expect(p.buckets.map((b) => b.key)).toEqual(['2034-05-15', '2034-05-16', '2034-05-17', '2034-05-18', '2034-05-19', '2034-05-20', '2034-05-21']);
    expect(p.label).toBe('Week 20, 2034 (15 May to 21 May)');
    expect([p.prevKey, p.nextKey]).toEqual(['2034-05-08', '2034-05-22']);
    expect(periodRange('week', '2034-05-15').start).toBe('2034-05-15'); // a Monday is its own start
    expect(periodRange('week', '2034-05-21').start).toBe('2034-05-15'); // a Sunday ends the week
  });
  it('Week 1 across a year end (ISO): 29 Dec 2025 to 4 Jan 2026; 2026 has a Week 53', () => {
    const p = periodRange('week', '2026-01-02');
    expect([p.start, p.end, p.label]).toEqual(['2025-12-29', '2026-01-04', 'Week 1, 2026 (29 Dec to 4 Jan)']);
    expect(isoWeekOf('2026-12-31')).toEqual({ week: 53, year: 2026 });
    expect(isoWeekOf('2027-01-03')).toEqual({ week: 53, year: 2026 });
    expect(isoWeekOf('2027-01-04')).toEqual({ week: 1, year: 2027 });
  });
  it('month: first to last day, weekly buckets cut at the edges; December → January', () => {
    const p = periodRange('month', '2026-12-31');
    expect([p.start, p.end, p.label, p.prevKey, p.nextKey]).toEqual(['2026-12-01', '2026-12-31', 'December 2026', '2026-11-01', '2027-01-01']);
    expect(p.buckets.map((b) => [b.start, b.end])).toEqual([
      ['2026-12-01', '2026-12-06'], ['2026-12-07', '2026-12-13'], ['2026-12-14', '2026-12-20'], ['2026-12-21', '2026-12-27'], ['2026-12-28', '2026-12-31'],
    ]);
    expect(periodRange('month', '2027-01-15').prevKey).toBe('2026-12-01');
  });
  it('leap year: February 2024 has 29 days, 2023 has 28', () => {
    expect(periodRange('month', '2024-02-10').end).toBe('2024-02-29');
    expect(periodRange('month', '2023-02-10').end).toBe('2023-02-28');
    expect(isDayKey('2024-02-29')).toBe(true);
    expect(isDayKey('2023-02-29')).toBe(false);
  });
  it('year: 12 monthly buckets, prev and next year', () => {
    const p = periodRange('year', '2034-05-20');
    expect([p.start, p.end, p.label, p.prevKey, p.nextKey]).toEqual(['2034-01-01', '2034-12-31', '2034', '2033-01-01', '2035-01-01']);
    expect(p.buckets).toHaveLength(12);
    expect(p.buckets[1]).toEqual({ key: '2034-02', label: 'Feb', start: '2034-02-01', end: '2034-02-28' });
  });
  it('bad type or day → null', () => {
    expect(periodRange('day', '2034-05-20')).toBeNull();
    expect(periodRange('week', '2034-02-30')).toBeNull();
    expect(periodRange('month', '20-05-2034')).toBeNull();
  });
});

describe(`Definitions (TZ=${tz})`, () => {
  it('completed: a postable work when Post is Published (posting date); a non-postable work when its final live step is approved', () => {
    const r = row('c1');
    expect(completionOf(r, [step('c1', 'Design', 1, { status: 'Approved', approvedAt: stamp(-3) }), step('c1', 'Post', 2, { status: 'Published', postedAt: stamp(-1) })]))
      .toEqual({ completed: true, at: k(-1), via: 'post' });
    expect(completionOf(r, [step('c1', 'Design', 1, { status: 'Approved' }), step('c1', 'Post', 2, { status: 'Not Started' })]).completed).toBe(false);
    // Non-postable "Other" with Content only: the final step decides (no Design needed).
    expect(completionOf(row('c2', { contentType: 'Other', hasPostStage: false }), [step('c2', 'Content', 1, { status: 'Approved', approvedAt: stamp(-2) })]))
      .toEqual({ completed: true, at: k(-2), via: 'final_step' });
    // A skipped Post step: the final live step decides.
    expect(completionOf(r, [step('c1', 'Design', 1, { status: 'Approved', approvedAt: stamp(-2) }), step('c1', 'Post', 2, { isSkipped: true })]).via).toBe('final_step');
    expect(completionOf(r, []).completed).toBe(false);
  });
  it('on time vs late: completed date against the publish date (IST); 23:30 IST on the publish day is on time', () => {
    const r = row('t1', { postingDate: k(0) });
    const posted = (when) => [step('t1', 'Post', 1, { status: 'Published', postedAt: when })];
    expect(statusBucketOf(r, posted(new Date(`${k(0)}T18:00:00Z`)), NOW)).toBe('completed_on_time'); // 23:30 IST
    expect(statusBucketOf(r, posted(new Date(`${k(0)}T19:00:00Z`)), NOW)).toBe('completed_late'); // 00:30 IST next day
  });
  it('planned and approved: drafts are not planned; submitted and changes_requested rows wait for plan approval', () => {
    expect(statusBucketOf(row('d', { rowStatus: 'draft' }), [], NOW)).toBeNull();
    expect(statusBucketOf(row('s', { rowStatus: 'submitted' }), [], NOW)).toBe('awaiting_plan_approval');
    expect(statusBucketOf(row('x', { rowStatus: 'changes_requested' }), [], NOW)).toBe('awaiting_plan_approval');
  });
  it('pending buckets, first match wins: overdue > waiting approval > in progress > not started', () => {
    const r = row('p');
    const overdue = step('p', 'Script', 1, { status: 'In Progress', deadline: k(-1), startedAt: stamp(-3) });
    const waiting = step('p', 'Design', 2, { status: 'Feedback', awaitingReview: true, deadline: k(2), firstSubmittedAt: stamp(-1), latestSubmittedAt: stamp(-1) });
    const started = step('p', 'Shoot', 3, { status: 'In Progress', deadline: k(3), startedAt: stamp(-1) });
    const fresh = step('p', 'Edit', 4, { status: 'Not Started', deadline: k(4) });
    expect(statusBucketOf(r, [overdue, waiting, started, fresh], NOW)).toBe('overdue');
    expect(statusBucketOf(r, [waiting, started, fresh], NOW)).toBe('waiting_approval');
    expect(statusBucketOf(r, [started, fresh], NOW)).toBe('in_progress');
    expect(statusBucketOf(r, [fresh], NOW)).toBe('not_started');
  });
  it('step overdue: open, unlocked and past its due day; due today is never overdue; a locked step is never overdue', () => {
    expect(stepOverdueDays(step('o', 'Edit', 1, { status: 'In Progress', deadline: k(-2) }), NOW)).toBe(2);
    expect(stepOverdueDays(step('o', 'Edit', 1, { status: 'In Progress', deadline: k(0) }), NOW)).toBe(0);
    expect(stepOverdueDays(step('o', 'Edit', 1, { status: 'Not Started', isLocked: true, deadline: k(-2) }), NOW)).toBe(0);
    expect(stepOverdueDays(step('o', 'Edit', 1, { status: 'Approved', deadline: k(-2) }), NOW)).toBe(0);
  });
  it('step late: handed in after its due day, the delay-reason rule (Post: posting)', () => {
    expect(stepLateDays(step('l', 'Script', 1, { status: 'Approved', deadline: k(-5), firstSubmittedAt: stamp(-2) }))).toBe(3);
    expect(stepLateDays(step('l', 'Script', 1, { status: 'Approved', deadline: k(-5), firstSubmittedAt: new Date(`${k(-5)}T18:00:00Z`) }))).toBe(0);
    expect(stepLateDays(step('l', 'Post', 1, { status: 'Published', deadline: k(-1), postedAt: stamp(0) }))).toBe(1);
  });
  it('skipped steps are ignored everywhere (overdue, late, bucket, completion)', () => {
    const r = row('k');
    const skipped = step('k', 'Script', 1, { isSkipped: true, status: 'Not Started', deadline: k(-9) });
    const post = step('k', 'Post', 2, { status: 'Published', deadline: k(0), postedAt: stamp(0) });
    expect(stepOverdueDays(skipped, NOW)).toBe(0);
    expect(statusBucketOf(r, [skipped, post], NOW)).toBe('completed_on_time');
    expect(rootCause([skipped, post], null, NOW).root).toBeNull();
  });
  it(`stuck: pending and (overdue, or waiting for approval more than ${STUCK_WAIT_DAYS} days)`, () => {
    const r = row('st');
    const wait = (days) => [step('st', 'Design', 1, { status: 'Feedback', awaitingReview: true, deadline: k(5), firstSubmittedAt: stamp(-days), latestSubmittedAt: stamp(-days) })];
    expect(isStuck(r, wait(STUCK_WAIT_DAYS), NOW)).toBe(false);
    expect(isStuck(r, wait(STUCK_WAIT_DAYS + 1), NOW)).toBe(true);
    expect(isStuck(r, [step('st', 'Script', 1, { status: 'In Progress', deadline: k(-1) })], NOW)).toBe(true);
    expect(isStuck(r, [step('st', 'Script', 1, { status: 'In Progress', deadline: k(1) })], NOW)).toBe(false);
  });
});

describe(`stuckAt: each state (TZ=${tz})`, () => {
  const cases = [
    ['not_started_overdue', { status: 'Not Started', deadline: k(-3) }, 3],
    ['in_progress_overdue', { status: 'In Progress', deadline: k(-2), startedAt: stamp(-4) }, 2],
    ['waiting_approval', { status: 'Feedback', awaitingReview: true, deadline: k(2), latestSubmittedAt: stamp(-4), approverIds: ['L1'], approverNames: ['Lead One'] }, 4],
    ['changes_requested', { status: 'Feedback', awaitingReview: false, deadline: k(-1) }, 1],
    ['blocked', { status: 'Blocked', deadline: k(3), blockedSince: stamp(-5), blockerReason: 'Waiting for data' }, 5],
    ['paused', { status: 'In Progress', pauseState: 'paused', pausedSince: stamp(-2), pauseReason: 'Urgent work', deadline: k(3) }, 2],
  ];
  for (const [state, fields, days] of cases) {
    it(state, () => {
      const s = step('sa', 'Shoot', 2, fields);
      const out = stuckAt([step('sa', 'Script', 1, { status: 'Approved' }), s, step('sa', 'Edit', 3, { isLocked: true, deadline: k(9) })], NOW);
      expect(out).toMatchObject({ stepId: s.id, stageKey: 'Shoot', ownerName: 'Shoot Owner', state, days });
      if (state === 'waiting_approval') expect(out).toMatchObject({ approverIds: ['L1'], approverNames: ['Lead One'] });
      if (state === 'blocked') expect(out.reason).toBe('Waiting for data');
      if (state === 'paused') expect(out.reason).toBe('Urgent work');
    });
  }
  it('locked: every unfinished step is locked (the current one waits on another work)', () => {
    const out = stuckAt([step('lk', 'Edit', 1, { isLocked: true, status: 'Not Started', deadline: k(-1) })], NOW);
    expect(out).toMatchObject({ state: 'locked', days: 1 });
  });
  it('on track or finished: null', () => {
    expect(stuckAt([step('ok', 'Shoot', 1, { status: 'In Progress', deadline: k(2) })], NOW)).toBeNull();
    expect(stuckAt([step('ok', 'Shoot', 1, { status: 'Approved' })], NOW)).toBeNull();
  });
});

describe(`rootCause (TZ=${tz})`, () => {
  it('writer late → Shoot, Edit and Post are causedBy Script (owner, days, delay reason); same upstream as the delay-reason feature', () => {
    const steps = [
      step('rc', 'Script', 1, { status: 'Approved', ownerName: 'Asha Writer', deadline: k(-8), firstSubmittedAt: stamp(-5), approvedAt: stamp(-5), delayReason: { category: 'Technical issue', note: 'Laptop died' } }),
      step('rc', 'Shoot', 2, { status: 'Approved', deadline: k(-6), unlockedAt: stamp(-5), firstSubmittedAt: stamp(-3), approvedAt: stamp(-3) }),
      step('rc', 'Edit', 3, { status: 'Approved', deadline: k(-4), unlockedAt: stamp(-3), firstSubmittedAt: stamp(-2), approvedAt: stamp(-2) }),
      step('rc', 'Post', 4, { status: 'Published', deadline: k(0), unlockedAt: stamp(-2), postedAt: stamp(1) }),
    ];
    const out = rootCause(steps, null, NOW);
    expect(out.root).toMatchObject({ kind: 'late_step', stageKey: 'Script', ownerName: 'Asha Writer', days: 3, delayReason: { category: 'Technical issue' } });
    expect(out.root.text).toBe('Script approved 3 days late (Asha Writer): Technical issue');
    for (const s of steps.slice(1)) expect(out.causedBy[s.id]).toBe(out.root);
    // The upstream each step records is the delay-reason feature's (upstreamDelay of the previous step).
    expect(out.upstream[steps[1].id]).toEqual(upstreamDelay(steps[1], steps[0]));
    expect(out.upstream[steps[1].id]).toEqual({ stageKey: 'Script', ownerName: 'Asha Writer', daysLate: 3 });
  });
  it('approval wait: handed in on time, approved late → an approval-wait origin (approver, days); the next step is caused by it', () => {
    const steps = [
      step('aw', 'Design', 1, { status: 'Approved', deadline: k(-5), firstSubmittedAt: stamp(-6), approvedAt: stamp(-2), approvedByName: 'Lena Lead' }),
      step('aw', 'Post', 2, { status: 'Published', deadline: k(-3), unlockedAt: stamp(-2), postedAt: stamp(-1) }),
    ];
    const out = rootCause(steps, null, NOW);
    expect(out.root).toMatchObject({ kind: 'approval_wait', stageKey: 'Design', approverName: 'Lena Lead', days: 3 });
    expect(out.root.text).toBe('Design approved 3 days late, waiting for approval (Lena Lead)');
    expect(out.causedBy[steps[1].id]).toBe(out.root);
  });
  it('late plan approval: the first step was created after its deadline → plan_approval, and the step is caused by it', () => {
    const first = step('pl', 'Script', 1, { status: 'In Progress', deadline: k(-4), createdAt: stamp(-2), startedAt: stamp(-2) });
    const out = rootCause([first, step('pl', 'Shoot', 2, { isLocked: true, deadline: k(3) })], { approvedAt: stamp(-2) }, NOW);
    expect(out.root).toMatchObject({ kind: 'plan_approval', days: 2 });
    expect(out.root.text).toBe("Plan approved 2 days after the first step's deadline");
    expect(out.causedBy[first.id]).toBe(out.root);
    expect(out.upstream[first.id]).toEqual(arrivedLateDelay(k(-4), stamp(-2)));
  });
  it('no delay: no root, nothing caused', () => {
    const steps = [
      step('nd', 'Script', 1, { status: 'Approved', deadline: k(-5), firstSubmittedAt: stamp(-6), approvedAt: stamp(-5) }),
      step('nd', 'Post', 2, { status: 'Published', deadline: k(-1), unlockedAt: stamp(-5), postedAt: stamp(-1) }),
    ];
    const out = rootCause(steps, null, NOW);
    expect(out.root).toBeNull();
    expect(out.causedBy).toEqual({});
  });
  it('a later step late on its own after an on-time chain is its own origin', () => {
    const steps = [
      step('ow', 'Script', 1, { status: 'Approved', deadline: k(-5), firstSubmittedAt: stamp(-6), approvedAt: stamp(-5) }),
      step('ow', 'Shoot', 2, { status: 'In Progress', deadline: k(-1), unlockedAt: stamp(-5), startedAt: stamp(-4) }),
    ];
    const out = rootCause(steps, null, NOW);
    expect(out.root).toMatchObject({ kind: 'late_step', stageKey: 'Shoot', open: true, days: 1 });
    expect(out.root.text).toBe('Shoot 1 day overdue (Shoot Owner)');
    expect(stepUpstream(steps[1], steps[0])).toBeNull();
  });
});

describe(`summarize: invariants and figures (TZ=${tz})`, () => {
  // Rows publish across a whole year; some in other calendars; one draft.
  const rows = [];
  const steps = [];
  const kinds = ['done_on_time', 'done_late', 'overdue', 'waiting', 'in_progress', 'not_started', 'submitted', 'draft'];
  for (let i = 0; i < 48; i++) {
    const id = `r${i}`;
    const publish = `2034-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`;
    const kind = kinds[i % kinds.length];
    const calendar = ['sm', 'ads', 'sales'][i % 3];
    rows.push(row(id, { postingDate: publish, calendar, rowStatus: kind === 'submitted' ? 'submitted' : kind === 'draft' ? 'draft' : 'approved', contentType: i % 2 ? 'Reel' : 'Static Post' }));
    if (kind === 'submitted' || kind === 'draft') continue;
    const owner = i % 4 === 0 ? 'P1' : 'P2';
    if (kind === 'done_on_time' || kind === 'done_late') {
      steps.push(step(id, 'Design', 1, { status: 'Approved', ownerId: owner, deadline: addDaysKey(publish, -2), firstSubmittedAt: stamp(-400), approvedAt: stamp(-399) }));
      steps.push(step(id, 'Post', 2, { status: 'Published', ownerId: 'P3', deadline: publish, postedAt: new Date(`${addDaysKey(publish, kind === 'done_late' ? 2 : 0)}T06:00:00Z`) }));
    } else if (kind === 'overdue') {
      steps.push(step(id, 'Design', 1, { status: 'In Progress', ownerId: owner, deadline: k(-3), startedAt: stamp(-5) }));
    } else if (kind === 'waiting') {
      steps.push(step(id, 'Design', 1, { status: 'Feedback', awaitingReview: true, ownerId: owner, deadline: k(4), firstSubmittedAt: stamp(-4), latestSubmittedAt: stamp(-4) }));
    } else if (kind === 'in_progress') {
      steps.push(step(id, 'Design', 1, { status: 'In Progress', ownerId: owner, deadline: k(4), startedAt: stamp(-1) }));
    } else {
      steps.push(step(id, 'Design', 1, { status: 'Not Started', ownerId: owner, deadline: k(6) }));
    }
  }

  const check = (res, label) => {
    const s = res.summary;
    expect(s.approved, label).toBeLessThanOrEqual(s.planned);
    expect(s.completed + s.pending, label).toBe(s.approved);
    expect(s.onTime + s.late, label).toBe(s.completed);
    expect(s.approved + s.awaitingPlanApproval, label).toBe(s.planned);
    expect(Object.values(s.pendingBreakdown).reduce((a, b) => a + b, 0), label).toBe(s.pending);
    expect(res.statusBreakdown.reduce((a, b) => a + b.count, 0), label).toBe(s.planned);
    expect(res.statusBreakdown.map((b) => b.bucket), label).toEqual([...REPORT_STATUS_BUCKETS]);
    for (const f of ['planned', 'approved', 'completed', 'onTime', 'late', 'pending']) {
      expect(res.byCalendar.reduce((a, c) => a + c[f], 0), `${label} byCalendar ${f}`).toBe(s[f]);
    }
    expect(res.trend.reduce((a, t) => a + t.planned, 0), `${label} trend planned`).toBe(s.planned);
    expect(res.trend.reduce((a, t) => a + t.completed, 0), `${label} trend completed`).toBe(s.completed);
    expect(res.trend.reduce((a, t) => a + t.onTime, 0), `${label} trend on time`).toBe(s.onTime);
    expect(res.works).toHaveLength(s.planned);
  };

  for (const type of ['week', 'month', 'year']) {
    for (const calendar of ['all', 'sm', 'ads', 'sales']) {
      for (const person of ['all', 'P1']) {
        it(`${type} · calendar ${calendar} · person ${person}`, () => {
          const period = periodRange(type, '2034-03-03');
          check(summarize(rows, steps, { period, calendar, person, now: NOW }), `${type}/${calendar}/${person}`);
        });
      }
    }
  }

  it('year, all calendars: exact figures (drafts out, submitted rows awaiting plan approval)', () => {
    const res = summarize(rows, steps, { period: periodRange('year', '2034-01-01'), calendar: 'all', person: 'all', now: NOW });
    expect(res.summary).toMatchObject({ planned: 42, approved: 36, awaitingPlanApproval: 6, completed: 12, onTime: 6, late: 6, pending: 24 });
    expect(res.summary.pendingBreakdown).toEqual({ overdue: 6, waitingApproval: 6, inProgress: 6, notStarted: 6 });
    // Overdue (6) plus waiting 4 days > 2 (6).
    expect(res.summary.stuck).toBe(12);
  });

  it('person: only works where the person owns a live step, and only their steps in step figures', () => {
    const res = summarize(rows, steps, { period: periodRange('year', '2034-01-01'), calendar: 'all', person: 'P1', now: NOW });
    const own = new Set(steps.filter((s) => s.ownerId === 'P1').map((s) => s.rowId));
    expect(res.works.map((w) => w.id).sort()).toEqual([...own].sort());
    // P3 owns every Post step; P1's figures never count them.
    const p3 = summarize(rows, steps, { period: periodRange('year', '2034-01-01'), calendar: 'all', person: 'P3', now: NOW });
    expect(p3.summary.lateOverdueNow.stepsHandedInLate).toBe(6);
    expect(res.summary.lateOverdueNow.stepsHandedInLate).toBe(0);
  });

  it('work timeline: per-step dates, wait, delay reason and cause', () => {
    const r = row('tl', { postingDate: k(0) });
    const list = [
      step('tl', 'Script', 1, { status: 'Approved', deadline: k(-6), firstSubmittedAt: stamp(-4), latestSubmittedAt: stamp(-4), approvedAt: stamp(-3), approvedByName: 'Lena Lead', delayReason: { category: 'Brief unclear', note: 'Brief changed twice' } }),
      step('tl', 'Shoot', 2, { status: 'In Progress', deadline: k(-1), unlockedAt: stamp(-3), startedAt: stamp(-3) }),
    ];
    const d = workTimeline(r, list, null, NOW);
    expect(d.steps[0]).toMatchObject({ stageKey: 'Script', due: k(-6), submitted: k(-4), approved: k(-3), daysLate: 2, approvalWait: { days: 1, approverName: 'Lena Lead', waiting: false }, delayReason: { category: 'Brief unclear' } });
    expect(d.steps[1]).toMatchObject({ stageKey: 'Shoot', daysOverdue: 1, causedBy: 'Caused by Script approved 3 days late (Script Owner): Brief unclear' });
    expect(d.stuckAt).toMatchObject({ stageKey: 'Shoot', state: 'in_progress_overdue', days: 1 });
    expect(d.work).toMatchObject({ bucket: 'overdue', rootCause: 'Script approved 3 days late (Script Owner): Brief unclear' });
  });
});
