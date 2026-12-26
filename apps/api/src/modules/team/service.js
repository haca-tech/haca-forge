import { eligiblePreferencesForUpdate } from '../people/eligibility.js';
import { avatarKeyOf } from '../../lib/storage/fileRefs.js';
import { afterOwnerChange } from '../workItems/pause.service.js';
import { calendarQueryFor } from '../workItems/deciders.js';
import mongoose from 'mongoose';
import { countAwaitingReview, markAwaitingReview } from '../workItems/reviewState.js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Person } from '../people/model.js';
import { Department } from '../departments/model.js';
import { WorkItem } from '../workItems/model.js';
import { Rating } from '../submissions/model.js';
import { ActivityEvent } from '../activity/model.js';
import { PersonChangeAudit } from './audit.model.js';
import { workloadByPerson, workloadOfPerson } from '../workload/service.js';
import { evaluateSteps } from '../workItems/timeLabels.js';
import { oneRatingPerStep } from '../submissions/ratingsPerStep.js';
import { Session } from '../auth/session.model.js';
import { logActivity } from '../activity/service.js';
import { getRatingsSummary } from '../submissions/service.js';
import { disconnectUserSockets } from '../../lib/socketHub.js';
import { isStepStarted, calculateIndividualWorkMeasures, normalizeRole, ROLE_LABELS, hasTimeLabel, workerOnTime, ratingAverage, ROLE_KEYS, APPROVER_ROLES, isApprover, isReadOnlyViewer, isWorker, canSeeContactDetails,
  decisionCalendarsFor,
  istDateKey,
  isPastDueDay,
} from '@mmp/shared';
import * as access from '../../lib/accessResolver.js';
import { ownerProblem } from '../workItems/ownerRule.js';
import { canSeeContacts, hasPermission, isOperationalManager, isOwnScope, isProtectedAccount, isSuperuser } from '../../lib/roleAccess.js';
import { savePersonChange } from '../accessConfig/accessAdmin.service.js';

/**
 * Worker isolation guard: A executive (worker) accessing someone else's profile gets HTTP 404 (strictly anti-harvesting).
 */
export function enforceProfileAccess(targetPersonId, actor) {
  const actorRole = normalizeRole(actor?.role);
  const actorId = (actor?._id || actor?.id || actor?.userId)?.toString();
  const targetIdStr = targetPersonId.toString();

  if (isOwnScope(actorRole) && actorId !== targetIdStr) {
    const error = new Error('Profile not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }
}

/**
 * Get Team Directory
 * Strictly whitelist sorted by: name, department, jobRole, load (no performance/rating sort).
 */
export async function getTeamDirectory(query = {}, actor) {
  const {
    role,
    departmentId,
    status = 'active',
    loadBand,
    search,
    sortBy = 'name',
    sortDir = 'asc',
    page = 1,
    limit = 50,
  } = query;

  const filter = {};

  if (status && status !== 'all') {
    filter.status = status;
  }

  if (role && role !== 'all') {
    filter.role = role;
  }

  if (departmentId && departmentId !== 'all') {
    filter.departmentId = departmentId;
  }

  if (search && search.trim()) {
    const s = search.trim();
    filter.$or = [
      { name: { $regex: s, $options: 'i' } },
      { preferredName: { $regex: s, $options: 'i' } },
      { email: { $regex: s, $options: 'i' } },
      { jobRole: { $regex: s, $options: 'i' } },
      { skills: { $in: [new RegExp(s, 'i')] } },
    ];
  }

  const people = await Person.find(filter)
    .populate('departmentId', 'name code')
    .lean();

  const now = new Date();
  // Workload (step counts), one definition everywhere.
  const workloads = await workloadByPerson(people, now);

  // Phase PERF: everyone's open steps in one query (was one per person), in the order the
  // per-person query returned them (by status, then id), and one waiting-for-approval check.
  const allOpen = people.length
    ? await WorkItem.find({
        ownerId: { $in: people.map((p) => p._id) },
        status: { $nin: ['Approved', 'Published'] },
      })
        .sort({ ownerId: 1, status: 1, _id: 1 })
        .populate('contentPieceId', 'title topic code')
        .lean()
    : [];
  await markAwaitingReview(allOpen);
  const openByOwner = new Map();
  for (const it of allOpen) {
    const key = String(it.ownerId);
    if (!openByOwner.has(key)) openByOwner.set(key, []);
    openByOwner.get(key).push(it);
  }

  // Enhance each person with operational load, active counts, and current step
  const enhancedList = await Promise.all(
    people.map(async (person) => {
      const openItems = openByOwner.get(String(person._id)) || [];

      const inProgress = openItems.filter((it) => it.status === 'In Progress').length;
      const waitingApproval = openItems.filter((it) => it.awaitingReview).length;
      // No late-step count per person here: the directory never compares people by lateness.
      // Each person's own profile shows theirs (lateCount).

      // Find 'Now' item: In Progress first, then Feedback, Pending, Blocked
      const currentActiveItem =
        openItems.find((it) => it.status === 'In Progress') ||
        openItems.find((it) => it.status === 'Feedback') ||
        openItems.find((it) => it.status === 'Blocked') ||
        openItems.find((it) => it.status === 'Pending') ||
        null;

      let currentStep = null;
      if (currentActiveItem) {
        currentStep = {
          workItemId: currentActiveItem._id,
          title:
            currentActiveItem.title ||
            currentActiveItem.contentPieceId?.title ||
            currentActiveItem.contentPieceId?.topic ||
            'Deliverable',
          stageKey: currentActiveItem.stageKey || currentActiveItem.workType || 'Stage',
          status: currentActiveItem.status,
          dueDate: currentActiveItem.deadline || null,
          // Never late while waiting on a reviewer (the Overdue rule).
          isLate: currentActiveItem.deadline && !currentActiveItem.awaitingReview && currentActiveItem.status !== 'Pending' ? isPastDueDay(currentActiveItem.deadline, now) : false,
        };
      }

      return {
        _id: person._id,
        name: person.name,
        preferredName: person.preferredName || '',
        avatarUrl: avatarKeyOf(person),
        role: person.role,
        jobRole: person.jobRole || '',
        department: person.departmentId || null,
        status: person.status,
        workload: workloads.get(String(person._id)),
        currentStep,
        counts: {
          inProgress,
          waitingApproval,
        },
      };
    })
  );

  // Apply the in-memory filter for the computed load band. (No people filter on late work:
  // late work is found by step, in the Tracker's Overdue and Done late filters.)
  let filtered = enhancedList;
  if (loadBand && loadBand !== 'all') {
    const want = String(loadBand).toLowerCase();
    filtered = ['available', 'busy', 'over'].includes(want)
      ? filtered.filter((p) => String(p.workload?.band || '').toLowerCase() === want)
      : filtered;
  }

  // Whitelist sorting: name, department, jobRole. Never by load (workload is not a ranking).
  const allowedSortKeys = ['name', 'department', 'jobRole'];
  const effectiveSortKey = allowedSortKeys.includes(sortBy) ? sortBy : 'name';
  const multiplier = sortDir === 'desc' ? -1 : 1;

  filtered.sort((a, b) => {
    if (effectiveSortKey === 'department') {
      const deptA = a.department?.name || '';
      const deptB = b.department?.name || '';
      return deptA.localeCompare(deptB) * multiplier;
    }
    if (effectiveSortKey === 'jobRole') {
      return (a.jobRole || '').localeCompare(b.jobRole || '') * multiplier;
    }
    // Default: name (preferred name considered if present)
    const nameA = a.preferredName || a.name || '';
    const nameB = b.preferredName || b.name || '';
    return nameA.localeCompare(nameB) * multiplier;
  });

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));
  const total = filtered.length;
  const totalPages = Math.ceil(total / limitNum) || 1;
  const paginated = filtered.slice((pageNum - 1) * limitNum, pageNum * limitNum);

  return {
    items: paginated,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages,
    },
  };
}

/**
 * Get Base Profile & KPI Strip
 */
export async function getPersonBaseProfile(targetPersonId, actor) {
  enforceProfileAccess(targetPersonId, actor);

  const person = await Person.findById(targetPersonId)
    .populate('departmentId', 'name code')
    .lean();

  if (!person) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const now = new Date();

  // Open steps
  const openItems = await WorkItem.find({
    ownerId: person._id,
    status: { $nin: ['Approved', 'Published'] },
  }).lean();
  await markAwaitingReview(openItems);

  const inProgress = openItems.filter((it) => it.status === 'In Progress').length;
  const waitingApproval = openItems.filter((it) => it.awaitingReview).length;
  const workload = await workloadOfPerson(person, now);

  // Completed steps for on-time rate
  const completedItems = await WorkItem.find({
    ownerId: person._id,
    status: { $in: ['Approved', 'Published'] },
  }).lean();

  // Phase 7: the shared time labels. Late = open steps labelled Overdue (a locked step is
  // never overdue); on-time leaves out steps delayed by an earlier step.
  const facts = await evaluateSteps([...openItems, ...completedItems], { now, withElapsed: false });
  const labelsOf = (it) => facts.get(String(it._id))?.labels || [];
  const late = openItems.filter((it) => hasTimeLabel(labelsOf(it), 'overdue')).length;
  const blockedCount = openItems.filter((it) => hasTimeLabel(labelsOf(it), 'blocked')).length;
  const onTime = workerOnTime(completedItems.map(labelsOf));

  const onTimeRate = onTime.rate;

  // Ratings calculation with minimum 3-rating visibility threshold
  // Phase 8: one rating per step (on its latest approved submission), 3-rating minimum.
  const ratedStepIds = [...openItems, ...completedItems].map((it) => it._id);
  const perStep = await oneRatingPerStep(ratedStepIds);
  const ratingSummary = ratingAverage([...perStep.values()].map((r) => r.score));
  const averageRating = ratingSummary.average;
  const ratingCount = ratingSummary.count;

  // Contact details: hidden from workers only (Phase 12b: the read-only heads see them).
  const isSelf = String(actor._id || actor.id || actor.userId) === String(targetPersonId);
  const hideContact = !canSeeContacts(actor) && !isSelf;

  return {
    _id: person._id,
    name: person.name,
    preferredName: person.preferredName || '',
    avatarUrl: avatarKeyOf(person),
    role: person.role,
    jobRole: person.jobRole || '',
    department: person.departmentId || null,
    status: person.status,
    createdAt: person.createdAt,
    lastLoginAt: person.lastLoginAt || person.lastLogin || null,
    languages: person.languages || [],
    skills: person.skills || [],
    workPreferences: person.workPreferences || [],
    about: person.about || '',
    email: hideContact ? null : person.email,
    phone: hideContact ? null : person.phone || '',
    whatsappNumber: hideContact ? null : person.whatsappNumber || '',
    activeStepLimit: workload.limit,
    kpis: {
      workload,
      inProgressCount: inProgress,
      waitingApprovalCount: waitingApproval,
      lateCount: late,
      blockedCount,
      onTimeRate,
      onTimeCount: onTime.onTime,
      onTimeTotal: onTime.total,
      delayedByEarlier: onTime.delayedByEarlier,
      delayedText: onTime.delayedText,
      averageRating,
      ratingCount,
    },
  };
}

/**
 * 8-Week Load History & Overview
 */
export async function getPersonOverview(targetPersonId, actor, query = {}) {
  enforceProfileAccess(targetPersonId, actor);

  const person = await Person.findById(targetPersonId)
    .populate('departmentId', 'name code')
    .lean();
  if (!person) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const now = new Date();

  // Right Now: active items in progress, feedback, pending, blocked
  const activeItems = await WorkItem.find({
    ownerId: person._id,
    status: { $in: ['In Progress', 'Feedback', 'Pending', 'Blocked'] },
  })
    .populate('contentPieceId', 'title topic code calendar channel')
    .sort({ deadline: 1 })
    .lean();
  await markAwaitingReview(activeItems);

  const rightNow = activeItems.map((item) => {
    const measures = calculateIndividualWorkMeasures(item, now);
    return {
      _id: item._id,
      title: item.title || item.contentPieceId?.title || item.contentPieceId?.topic || 'Deliverable',
      stageKey: item.stageKey || item.workType || 'Stage',
      status: item.status,
      awaitingReview: Boolean(item.awaitingReview),
      deadline: item.deadline || null,
      calendar: item.calendar || item.contentPieceId?.calendar || item.channel || 'sm',
      measures,
      contentPieceId: item.contentPieceId?._id || item.contentPieceId,
    };
  });

  // Next Up: Not Started items assigned to worker
  const nextItems = await WorkItem.find({
    ownerId: person._id,
    status: 'Not Started',
  })
    .populate('contentPieceId', 'title topic code calendar channel')
    .sort({ deadline: 1 })
    .limit(10)
    .lean();

  const nextUp = nextItems.map((item) => ({
    _id: item._id,
    title: item.title || item.contentPieceId?.title || item.contentPieceId?.topic || 'Deliverable',
    stageKey: item.stageKey || item.workType || 'Stage',
    status: item.status,
    deadline: item.deadline || null,
    calendar: item.calendar || item.contentPieceId?.calendar || item.channel || 'sm',
    contentPieceId: item.contentPieceId?._id || item.contentPieceId,
  }));

  // 8-week workload trend: for each of the last 8 calendar weeks, the steps due that week.
  const loadTrend = [];
  const startOfThisWeek = new Date(now);
  const day = startOfThisWeek.getDay();
  const diffToMonday = (day === 0 ? -6 : 1) - day;
  startOfThisWeek.setDate(startOfThisWeek.getDate() + diffToMonday);
  startOfThisWeek.setHours(0, 0, 0, 0);

  // Retrieve all steps ever assigned to this person to evaluate weekly state
  const allAssigned = await WorkItem.find({ ownerId: person._id }).lean();

  for (let w = 7; w >= 0; w--) {
    const weekStart = new Date(startOfThisWeek);
    weekStart.setDate(weekStart.getDate() - w * 7);

    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);

    const weekNumber = Math.ceil(
      ((weekStart - new Date(weekStart.getFullYear(), 0, 1)) / 86400000 + 1) / 7
    );

    // Steps due that week (IST days), any status except skipped: the workload trend.
    const startKey = istDateKey(weekStart);
    const endKey = istDateKey(weekEnd);
    const stepsDue = allAssigned.filter((it) => {
      if (it.isSkipped) return false;
      const key = istDateKey(it.deadline || it.dueDate);
      return Boolean(key) && key >= startKey && key <= endKey;
    }).length;

    loadTrend.push({
      weekLabel: `W${weekNumber}`,
      stepsDue,
      weekNumber,
      year: weekStart.getFullYear(),
      startDate: weekStart.toISOString(),
      endDate: weekEnd.toISOString(),
    });
  }

  // Work Breakdown by step type and calendar
  const workByType = {};
  const workByCalendar = {};

  allAssigned.forEach((it) => {
    const stage = it.stageKey || it.workType || 'Other';
    workByType[stage] = (workByType[stage] || 0) + 1;

    const cal = it.calendar || it.channel || 'sm';
    workByCalendar[cal] = (workByCalendar[cal] || 0) + 1;
  });

  // Operational summary for non-worker roles
  let operationalSummary = null;
  const personRole = normalizeRole(person.role);

  if (hasPermission(person, 'review.decide') && !isSuperuser(person)) {
    // Phase 13: the reviews waiting in this lead's calendars.
    const pendingReviewsCount = await countAwaitingReview(calendarQueryFor(await access.decisionCalendars(person)));
    const approvedPast30Days = await WorkItem.countDocuments({
      status: { $in: ['Approved', 'Published'] },
      approvedAt: { $gte: new Date(Date.now() - 30 * 86400000) },
    });
    operationalSummary = {
      role: personRole,
      pendingReviewsCount,
      approvedPast30Days,
    };
  } else if (hasPermission(person, 'calendar.plan') && !isSuperuser(person)) {
    const { CalendarPlan } = await import('../calendar/plan.model.js');
    const activePlansCount = await CalendarPlan.countDocuments({
      status: { $in: ['Draft', 'Submitted', 'Approved'] },
    });
    const upcomingPostingsCount = await WorkItem.countDocuments({
      stageKey: 'Post',
      status: { $nin: ['Published'] },
    });
    operationalSummary = {
      role: personRole,
      activePlansCount,
      upcomingPostingsCount,
    };
  }

  // Phase 7: open overdue and blocked steps (shared labels).
  const openForLabels = allAssigned.filter((it) => !['Approved', 'Published'].includes(it.status));
  const openFacts = await evaluateSteps(openForLabels, { now, withElapsed: false });
  const timeSummary = {
    openOverdue: openForLabels.filter((it) => hasTimeLabel(openFacts.get(String(it._id))?.labels, 'overdue')).length,
    blocked: openForLabels.filter((it) => hasTimeLabel(openFacts.get(String(it._id))?.labels, 'blocked')).length,
  };

  return {
    rightNow,
    nextUp,
    timeSummary,
    loadTrend,
    workByType,
    workByCalendar,
    skills: person.skills || [],
    workPreferences: person.workPreferences || [],
    operationalSummary,
  };
}

/**
 * Filterable Step List for Work Tab
 */
export async function getPersonWork(targetPersonId, actor, query = {}) {
  enforceProfileAccess(targetPersonId, actor);

  const {
    status,
    stageKey,
    calendar,
    startDate,
    endDate,
    page = 1,
    limit = 20,
  } = query;

  const filter = { ownerId: targetPersonId };

  if (status && status !== 'all') {
    filter.status = status;
  }

  if (stageKey && stageKey !== 'all') {
    filter.stageKey = stageKey;
  }

  if (calendar && calendar !== 'all') {
    filter.calendar = calendar;
  }

  if (startDate || endDate) {
    filter.deadline = {};
    if (startDate) filter.deadline.$gte = new Date(startDate);
    if (endDate) filter.deadline.$lte = new Date(endDate);
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const total = await WorkItem.countDocuments(filter);
  const items = await WorkItem.find(filter)
    .select('+delayReasons')
    .populate('contentPieceId', 'title topic code calendar channel')
    .sort({ deadline: 1, createdAt: -1 })
    .skip(skip)
    .limit(limitNum)
    .lean();

  const now = new Date();
  const facts = await evaluateSteps(items, { now, withElapsed: false });
  const formattedItems = items.map((it) => {
    const measures = calculateIndividualWorkMeasures(it, now);
    return {
      timeLabels: facts.get(String(it._id))?.labels || [],
      _id: it._id,
      title: it.title || it.contentPieceId?.title || it.contentPieceId?.topic || 'Deliverable',
      stageKey: it.stageKey || it.workType || 'Stage',
      status: it.status,
      calendar: it.calendar || it.contentPieceId?.calendar || it.channel || 'sm',
      deadline: it.deadline || null,
      revisions: it.revisions || 0,
      assignedAt: it.assignedAt || it.createdAt,
      unlockedAt: it.unlockedAt || null,
      startedAt: it.startedAt || null,
      submittedAt: it.submittedAt || null,
      decisionAt: it.decisionAt || null,
      approvedAt: it.approvedAt || null,
      postedAt: it.postedAt || null,
      rounds: it.rounds || [],
      intervals: it.intervals || [],
      measures,
      contentPieceId: it.contentPieceId?._id || it.contentPieceId,
      // The latest delay reason on this step (display only; never in the measures).
      delayReason: (it.delayReasons || []).at(-1) || null,
    };
  });

  return {
    items: formattedItems,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
}

/**
 * Ratings Tab
 */
export async function getPersonRatings(targetPersonId, actor) {
  enforceProfileAccess(targetPersonId, actor);
  return getRatingsSummary(targetPersonId, actor);
}

/**
 * Activity Tab
 */
export async function getPersonActivity(targetPersonId, actor, query = {}) {
  enforceProfileAccess(targetPersonId, actor);

  const { limit = 30 } = query;
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 30));

  // Retrieve domain events for person (strictly excluding chat)
  const events = await ActivityEvent.find({
    $or: [{ actorId: targetPersonId }, { entityId: targetPersonId }],
    entityType: { $ne: 'chat' },
  })
    .sort({ timestamp: -1 })
    .limit(limitNum)
    .populate('actorId', 'name role avatarUrl')
    .lean();

  const { sanitizeActivities } = await import('../workItems/viewerRules.js');
  return sanitizeActivities(events, actor);
}

/**
 * Changes Tab (Audit Log of Operational Attributes)
 * Accessible ONLY to admin and creative_lead/growth_lead.
 */
export async function getPersonChanges(targetPersonId, actor) {
  const actorRole = normalizeRole(actor?.role);
  if (!hasPermission(actor, 'people.manage_operational')) {
    const error = new Error('Forbidden: Only Admin and Creative Manager can view the operational changes audit log');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  // Contact fields (the actor's email) only for admin (Phase 8).
  const logs = await PersonChangeAudit.find({ personId: targetPersonId })
    .populate('actorId', hasPermission(actor, 'user.manage') ? 'name role email' : 'name role')
    .sort({ createdAt: -1 })
    .lean();

  return logs;
}

/**
 * Update Person Details & Record Operational Changes
 */
export async function updatePersonDetails(targetPersonId, updates, actor) {
  const actorRole = normalizeRole(actor?.role);
  const target = await Person.findById(targetPersonId);
  let accessChanges = null;

  if (!target) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const targetRole = normalizeRole(target.role);

  // Lead permission check (creative_lead, growth_lead): operational fields of workers and SM Managers only
  if (isOperationalManager(actor)) {
    if (isProtectedAccount(targetRole)) {
      const error = new Error('Forbidden: a lead cannot modify leadership accounts');
      error.code = 'FORBIDDEN';
      error.statusCode = 403;
      throw error;
    }

    if (updates.role && updates.role !== target.role) {
      const error = new Error('Forbidden: a lead cannot change roles');
      error.code = 'FORBIDDEN';
      error.statusCode = 403;
      throw error;
    }

    if (updates.status && updates.status !== target.status) {
      const error = new Error('Forbidden: a lead cannot alter account status');
      error.code = 'FORBIDDEN';
      error.statusCode = 403;
      throw error;
    }
  } else if (!hasPermission(actor, 'user.manage')) {
    const error = new Error('Forbidden: Insufficient privileges to update person details');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  // An unknown role is the caller's mistake: 400, not the schema's 500 (Phase 6).
  if (updates.role !== undefined && !ROLE_KEYS.includes(updates.role)) {
    const error = new Error(`Unknown role. Use one of: ${ROLE_KEYS.join(', ')}.`);
    error.code = 'INVALID_ROLE';
    error.statusCode = 400;
    throw error;
  }

  // Job role sets eligibility; preferences can only narrow it (checked before any write).
  {
    const eligiblePrefs = eligiblePreferencesForUpdate(target, updates);
    if (eligiblePrefs !== undefined) updates = { ...updates, workPreferences: eligiblePrefs };
  }

  // Active-step limit (workload): admin and the leads, a whole number from 1 to 20.
  if (updates.activeStepLimit !== undefined) {
    const limit = Number(updates.activeStepLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      const error = new Error('The limit must be a whole number from 1 to 20.');
      error.code = 'INVALID_LIMIT';
      error.statusCode = 400;
      throw error;
    }
    updates = { ...updates, activeStepLimit: limit };
  }

  // Audit log tracking for operational fields
  const trackedFields = ['jobRole', 'departmentId', 'workPreferences', 'weeklyCapacityHours', 'activeStepLimit'];
  const auditEntries = [];

  for (const field of trackedFields) {
    if (updates[field] !== undefined) {
      const oldVal = target[field];
      const newVal = updates[field];

      const isDifferent =
        Array.isArray(oldVal) || Array.isArray(newVal)
          ? JSON.stringify(oldVal || []) !== JSON.stringify(newVal || [])
          : String(oldVal || '') !== String(newVal || '');

      if (isDifferent) {
        auditEntries.push({
          personId: target._id,
          actorId: actor._id,
          field,
          oldValue: oldVal,
          newValue: newVal,
          reason: updates.reason || 'Operational update',
        });
        target[field] = newVal;
      }
    }
  }

  // Apply other allowed fields if admin
  if (hasPermission(actor, 'user.manage')) {
    if (updates.name !== undefined) target.name = updates.name.trim();
    if (updates.preferredName !== undefined) target.preferredName = updates.preferredName.trim();
    if (updates.email !== undefined) target.email = updates.email.toLowerCase().trim();
    // Role and status go through the admin page's savePersonChange (reason, guards, health check).
    if (updates.role !== undefined || updates.status !== undefined) accessChanges = { role: updates.role, status: updates.status, reason: updates.reason };
    if (updates.skills !== undefined) target.skills = updates.skills;
    if (updates.languages !== undefined) target.languages = updates.languages;
    if (updates.about !== undefined) target.about = updates.about;
    if (updates.phone !== undefined) target.phone = updates.phone;
    if (updates.whatsappNumber !== undefined) target.whatsappNumber = updates.whatsappNumber;
  }

  // One write per person: the other fields ride on the access change's save. When the access
  // change is refused (no reason, self, last admin, a calendar left without cover), nothing is saved.
  if (accessChanges) await savePersonChange(String(target._id), accessChanges, actor, { person: target });
  else await target.save();

  if (auditEntries.length > 0) {
    await PersonChangeAudit.insertMany(auditEntries);
  }

  await logActivity({
    entityType: 'person',
    entityId: target._id,
    actor,
    action: 'person.updated',
    metadata: { fields: Object.keys(updates) },
  });

  return getPersonBaseProfile(target._id, actor);
}

/**
 * Reassign Steps to Another Worker
 */
/**
 * Move a person's steps to someone else. Steps of approved plan posts are not moved here: the SM
 * Manager's move becomes one edit request per post (reason required), decided by the calendar's
 * approver; started steps keep their owner (explicitly chosen started steps: 409 STEP_STARTED).
 * Approvers and Admin cannot move approved posts' steps (403). Other steps move at once.
 */
export async function reassignSteps(sourcePersonId, { targetPersonId, workItemIds, reason }, actor) {
  const actorRole = normalizeRole(actor?.role);
  if (!hasPermission(actor, 'assignment.override')) {
    const error = new Error('Forbidden: Insufficient privileges to reassign steps');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  const targetPerson = await Person.findById(targetPersonId);
  if (!targetPerson) {
    const error = new Error('Target assignee not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  if (targetPerson.status !== 'active') {
    const error = new Error(`${targetPerson.name || 'This person'} is not active, so they cannot take steps.`);
    error.code = 'TARGET_NOT_ACTIVE';
    error.statusCode = 409;
    throw error;
  }

  const query = { ownerId: sourcePersonId };
  if (Array.isArray(workItemIds) && workItemIds.length > 0) {
    query._id = { $in: workItemIds };
  } else {
    // Reassign all active incomplete steps by default
    query.status = { $nin: ['Approved', 'Published'] };
  }

  // Every step must be one the target can own: their job role for production steps, a poster on
  // that step's calendar for Post. All or nothing.
  const moving = await WorkItem.find(query).select('_id title stageKey calendar contentPieceId status startedAt').lean();
  const explicit = Array.isArray(workItemIds) && workItemIds.length > 0;

  // Steps of approved plan posts: by edit request only.
  const { ContentPiece } = await import('../calendar/contentPiece.model.js');
  const pieceIds = [...new Set(moving.filter((s) => s.contentPieceId).map((s) => String(s.contentPieceId)))];
  const approvedPieces = pieceIds.length
    ? new Set((await ContentPiece.find({ _id: { $in: pieceIds }, rowStatus: 'approved' }).select('_id').lean()).map((p) => String(p._id)))
    : new Set();
  const planSteps = moving.filter((s) => s.contentPieceId && approvedPieces.has(String(s.contentPieceId)));
  let kept = [];
  let reasonText = '';
  if (planSteps.length) {
    const { assertPlanEditor, requireReason } = await import('../calendar/editRequest.service.js');
    assertPlanEditor(actor, "Steps on approved posts change owner only by the SM Manager's edit request, which the calendar's approver decides.");
    reasonText = requireReason(reason);
    kept = planSteps.filter((s) => isStepStarted(s));
    if (kept.length && explicit) {
      const error = new Error(`${kept.length === 1 ? `"${kept[0].title}" has` : `${kept.length} of these steps have`} started, so ${kept.length === 1 ? 'its' : 'their'} owner can't change. Nothing was moved.`);
      error.code = 'STEP_STARTED';
      error.statusCode = 409;
      error.details = { steps: kept.map((s) => String(s._id)) };
      throw error;
    }
  }
  const refused = [];
  for (const step of moving) {
    if (!step.stageKey) continue; // standalone work items have no step eligibility
    if (kept.includes(step)) continue; // started steps of approved posts stay where they are
    if (await ownerProblem(targetPerson, step)) refused.push(step); // the one owner rule
  }
  if (refused.length) {
    const error = new Error(
      `${targetPerson.name || 'This person'} cannot own ${refused.length === 1 ? `"${refused[0].title}"` : `${refused.length} of these steps`} (${[...new Set(refused.map((s) => s.stageKey))].join(', ')}). Nothing was moved.`
    );
    error.code = 'TARGET_NOT_ELIGIBLE';
    error.statusCode = 409;
    error.details = { steps: refused.map((s) => String(s._id)) };
    throw error;
  }

  const planIds = new Set(planSteps.map((s) => String(s._id)));
  const movingIds = moving.filter((w) => !planIds.has(String(w._id))).map((w) => w._id);
  const result = await WorkItem.updateMany({ ...query, _id: { $in: movingIds } }, {
    $set: {
      ownerId: targetPerson._id,
      assignedAt: new Date(),
    },
  });
  // Pending pause requests of the old owner are cancelled; paused steps stay paused.
  await afterOwnerChange(movingIds, actor);

  await logActivity({
    entityType: 'person',
    entityId: sourcePersonId,
    actor,
    action: 'steps.reassigned',
    metadata: {
      targetPersonId: targetPerson._id,
      reassignedCount: result.modifiedCount,
    },
  });

  // One edit request per approved post for its unstarted steps.
  const requested = [];
  const failed = [];
  const toRequest = planSteps.filter((s) => !isStepStarted(s));
  if (toRequest.length) {
    const { OWNER_FIELD_BY_STAGE } = await import('../calendar/planGrid.service.js');
    const { requestRowCellsEdit } = await import('../calendar/editRequest.service.js');
    const byPiece = new Map();
    for (const s of toRequest) {
      const k = String(s.contentPieceId);
      if (!byPiece.has(k)) byPiece.set(k, []);
      byPiece.get(k).push(s);
    }
    for (const [pieceId, steps] of byPiece) {
      const cells = Object.fromEntries(steps.map((s) => [`${OWNER_FIELD_BY_STAGE[s.stageKey]}Id`, String(targetPerson._id)]));
      try {
        await requestRowCellsEdit(pieceId, cells, reasonText, actor, 'team_reassign');
        requested.push({ rowId: pieceId, steps: steps.map((s) => String(s._id)) });
      } catch (err) {
        failed.push({ rowId: pieceId, steps: steps.map((s) => String(s._id)), message: err.message });
      }
    }
  }

  return {
    reassignedCount: result.modifiedCount,
    // Approved posts: edit requests sent to the approver, steps kept (started), requests refused.
    editRequested: requested.length > 0,
    request: requested[0] || null,
    editRequests: requested,
    keptStarted: kept.map((s) => String(s._id)),
    failedRequests: failed,
    targetPerson: {
      _id: targetPerson._id,
      name: targetPerson.name,
    },
  };
}

/**
 * Toggle Status (Suspend / Reactivate)
 */
export async function toggleStatus(personId, actor, { reason } = {}) {
  const actorRole = normalizeRole(actor?.role);
  if (!hasPermission(actor, 'user.manage')) {
    const error = new Error('Forbidden: Only Administrator can suspend or reactivate users');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  const person = await Person.findById(personId);
  if (!person) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  // Suspended → active; active or invited → suspended. An invited person becomes active only by
  // setting their password, never here. Goes through savePersonChange: reason, self-suspend and
  // last-admin guards, and the calendar health check.
  const nextStatus = person.status === 'suspended' ? 'active' : 'suspended';
  const saved = await savePersonChange(String(person._id), { status: nextStatus, reason }, actor);

  if (nextStatus === 'suspended') {
    await Session.deleteMany({ userId: person._id });
  }

  return {
    _id: person._id,
    status: saved?.status || nextStatus,
  };
}

/**
 * Reset Password
 */
export async function triggerPasswordReset(personId, actor) {
  const actorRole = normalizeRole(actor?.role);
  if (!hasPermission(actor, 'user.manage')) {
    const error = new Error('Forbidden: Only Administrator can trigger password resets');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  const person = await Person.findById(personId);
  if (!person) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  person.mustSetPassword = true;
  await person.save();

  return {
    success: true,
    message: `Password reset triggered for ${person.name}`,
  };
}

/**
 * A random 12-character temporary password that meets the account rules (at least one
 * uppercase letter, one lowercase letter, one number and one symbol). Look-alike characters
 * (0/O, 1/l/I) are left out so it can be read out or typed from a message without mistakes.
 */
export function generateTemporaryPassword(length = 12) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?'];
  const all = sets.join('');
  const pick = (chars) => chars[crypto.randomInt(chars.length)];
  const chars = sets.map(pick);
  while (chars.length < length) chars.push(pick(all));
  // Fisher-Yates shuffle with a cryptographic source, so the required characters are not always first.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/**
 * Regenerate Password (admin): replaces the person's password with a new temporary one and
 * returns it once, so the admin can pass it on when the person cannot sign in (forgotten
 * password, reset email not arriving). The person must change it right after signing in.
 * Every existing session is ended. The password itself is never stored or logged.
 */
export async function regeneratePassword(personId, actor) {
  if (!hasPermission(actor, 'user.manage')) {
    const error = new Error('Forbidden: Only Administrator can regenerate passwords');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }
  if (!mongoose.Types.ObjectId.isValid(personId)) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const actorId = (actor?._id || actor?.id || actor?.userId)?.toString();
  if (actorId && actorId === String(personId)) {
    const error = new Error('Change your own password from Settings, not here.');
    error.code = 'SELF_ACTION_NOT_ALLOWED';
    error.statusCode = 400;
    throw error;
  }

  const person = await Person.findById(personId);
  if (!person) {
    const error = new Error('Person not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const temporaryPassword = generateTemporaryPassword();
  person.passwordHash = await bcrypt.hash(temporaryPassword, 10);
  person.mustSetPassword = false;
  person.mustChangePassword = true;
  person.resetPasswordTokenHash = undefined;
  person.resetPasswordExpiresAt = undefined;
  person.refreshTokenHash = undefined;
  await person.save();

  await Session.deleteMany({ userId: person._id });
  disconnectUserSockets(person._id);

  await logActivity({
    entityType: 'person',
    entityId: person._id,
    actor,
    action: 'person.password_regenerated',
    metadata: { sessionsEnded: true },
  });

  return {
    name: person.name,
    email: person.email,
    status: person.status,
    temporaryPassword,
  };
}

/**
 * Force Logout (Revoke Sessions)
 */
export async function forceLogout(personId, actor) {
  const actorRole = normalizeRole(actor?.role);
  if (!hasPermission(actor, 'user.manage')) {
    const error = new Error('Forbidden: Only Administrator can revoke user sessions');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  await Session.deleteMany({ userId: personId });
  disconnectUserSockets(personId);

  return {
    success: true,
    message: 'All active sessions revoked',
  };
}

