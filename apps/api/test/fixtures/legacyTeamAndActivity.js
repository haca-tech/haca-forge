// Test-only references from before Phase PERF: the team directory with one open-step query per
// person, and the step activity built on the full Work Detail. The new versions must match.
import { Person } from '../../src/modules/people/model.js';
import { WorkItem } from '../../src/modules/workItems/model.js';
import { markAwaitingReview } from '../../src/modules/workItems/reviewState.js';
import { workloadByPerson } from '../../src/modules/workload/service.js';
import { avatarKeyOf } from '../../src/lib/storage/fileRefs.js';
import { getWorkItemById } from '../../src/modules/workItems/service.js';
import { listRecentActivities } from '../../src/modules/activity/service.js';
import { isPastDueDay } from '@mmp/shared';

export async function legacyGetTeamDirectory(query = {}, actor) {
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

  // Enhance each person with operational load, active counts, and current step
  const enhancedList = await Promise.all(
    people.map(async (person) => {
      const openItems = await WorkItem.find({
        ownerId: person._id,
        status: { $nin: ['Approved', 'Published'] },
      })
        .populate('contentPieceId', 'title topic code')
        .lean();
      await markAwaitingReview(openItems);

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

export async function legacyGetWorkItemActivities(id, user) {
  const item = await getWorkItemById(id, user);
  const { sanitizeActivities } = await import('../../src/modules/workItems/viewerRules.js');
  const activities = await listRecentActivities({ entityType: 'work_item', entityId: item._id, limit: 50 });
  return sanitizeActivities(activities, user, item);
}
