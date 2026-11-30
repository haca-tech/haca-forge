import { getDefaultPreferencesForJobRole } from '@mmp/shared';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { REQUESTABLE_ROLES, ROLE_KEYS, APPROVER_ROLES, READ_ONLY_VIEWER_ROLES, WORKER_ROLE } from '@mmp/shared';
import { AccessRequest } from './model.js';
import { Person } from '../people/model.js';
import { Department } from '../departments/model.js';
import { sendEmail } from '../../lib/email/index.js';
import { env } from '../../config/env.js';
import { eventBus, EVENTS } from '../../lib/events.js';
import { logActivity } from '../activity/service.js';
import { syncUserTeamChatMembership } from '../chat/service.js';
import { hasPermission, isProtectedAccount, rolesWith } from '../../lib/roleAccess.js';
import { changePersonAccess } from '../accessConfig/personAccess.service.js';

export async function resolveDepartmentObjectId(rawDept) {
  if (!rawDept) return null;
  if (rawDept instanceof mongoose.Types.ObjectId) return rawDept;

  const deptStr = String(rawDept).trim();
  if (!deptStr) return null;

  if (mongoose.Types.ObjectId.isValid(deptStr) && /^[0-9a-fA-F]{24}$/.test(deptStr)) {
    const foundById = await Department.findById(deptStr).select('_id');
    if (foundById) return foundById._id;
  }

  const escaped = deptStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const deptDoc = await Department.findOne({
    $or: [
      { code: deptStr },
      { name: deptStr },
      { code: new RegExp(`^${escaped}$`, 'i') },
      { name: new RegExp(`^${escaped}$`, 'i') },
    ],
  }).select('_id');

  return deptDoc ? deptDoc._id : null;
}

export async function submitAccessRequest(data) {
  const normalizedEmail = data.email ? data.email.toLowerCase().trim() : '';

  // Server-side guard: public request form strictly allows executive (worker) and sm_manager only
  if (!REQUESTABLE_ROLES.includes(data.requestedRole)) {
    const error = new Error('Only Team Member or SM Manager can be requested');
    error.code = 'INVALID_REQUESTED_ROLE';
    error.statusCode = 400;
    throw error;
  }

  // Check if active user already exists
  const existingUser = await Person.findOne({ email: normalizedEmail });
  if (existingUser) {
    const error = new Error('An account already exists with this email address. Please log in.');
    error.code = 'USER_EXISTS';
    error.statusCode = 409;
    throw error;
  }

  // Check if pending access request already exists
  const pendingReq = await AccessRequest.findOne({
    email: normalizedEmail,
    status: 'pending',
  });
  if (pendingReq) {
    const error = new Error('A request for this email is already pending.');
    error.code = 'DUPLICATE_PENDING_REQUEST';
    error.statusCode = 409;
    throw error;
  }

  // Resolve departmentId if not explicitly provided or if passed as a string/code
  const departmentId = await resolveDepartmentObjectId(data.departmentId || data.department);

  const accessRequest = await AccessRequest.create({
    name: data.name,
    email: normalizedEmail,
    phone: data.phone,
    department: data.department,
    departmentId,
    jobRole: data.jobRole,
    requestedRole: data.requestedRole,
    reason: data.reason,
    status: 'pending',
  });

  // Log activity event
  await logActivity({
    entityType: 'access_request',
    entityId: accessRequest._id,
    actor: null,
    action: 'access_request.submitted',
    toStatus: 'pending',
    metadata: {
      name: data.name,
      email: normalizedEmail,
      department: data.department,
      jobRole: data.jobRole,
      requestedRole: data.requestedRole,
    },
  });

  // Notify domain event bus
  eventBus.emit(EVENTS.ACCESS_REQUESTED, {
    id: accessRequest._id,
    name: data.name,
    email: normalizedEmail,
    department: data.department,
    requestedRole: data.requestedRole,
  });

  // Notify all active administrators via email
  try {
    const activeAdmins = await Person.find({ role: { $in: rolesWith('user.approve') }, status: 'active' }).select('email');
    const adminEmails = new Set(
      activeAdmins.map((a) => a.email?.toLowerCase().trim()).filter(Boolean)
    );
    if (env.ADMIN_SEED_EMAIL) {
      adminEmails.add(env.ADMIN_SEED_EMAIL.toLowerCase().trim());
    }

    const emailData = {
      name: data.name,
      email: normalizedEmail,
      department: data.department,
      jobRole: data.jobRole,
      requestedRole: data.requestedRole,
    };

    // sendEmail retries once and never throws; a failure is logged.
    for (const adminEmail of adminEmails) {
      await sendEmail({ to: adminEmail, template: 'accessRequestReceived', data: emailData });
    }
  } catch (err) {
    // Non-blocking notification error
  }

  return accessRequest;
}

export async function listAccessRequests(query = {}) {
  const filter = {};
  if (query.status && query.status !== 'all') {
    filter.status = query.status;
  }

  if (query.department && query.department !== 'all') {
    if (mongoose.Types.ObjectId.isValid(query.department)) {
      filter.$or = [{ departmentId: query.department }, { department: query.department }];
    } else {
      filter.department = { $regex: new RegExp(`^${query.department}$`, 'i') };
    }
  }

  return AccessRequest.find(filter)
    .populate('reviewedBy', 'name email role')
    .populate('departmentId', 'name code')
    .populate('assignedDepartmentId', 'name code')
    .populate('assignedReportsToIds', 'name email role jobRole')
    .sort({ createdAt: -1 });
}

export async function approveAccessRequest(id, reviewData = {}, adminUser) {
  // Only full administrators can approve access requests
  if (!hasPermission(adminUser, 'user.approve')) {
    const error = new Error('Only administrators can approve access requests');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  const accessReq = await AccessRequest.findById(id);
  if (!accessReq) {
    const error = new Error('Access request not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  if (accessReq.status === 'approved') {
    const error = new Error('Access request has already been approved');
    error.code = 'ALREADY_APPROVED';
    error.statusCode = 400;
    throw error;
  }

  const assignedRole = reviewData.assignedRole || accessReq.requestedRole || WORKER_ROLE;

  // Only admin may grant admin, creative_lead/growth_lead, or creative_head/production_head
  if (isProtectedAccount(assignedRole) && !hasPermission(adminUser, 'user.manage')) {
    const error = new Error('Only an Admin can grant the Admin, Marketing Head, Production Head, Creative Manager or Marketing Growth Manager roles');
    error.code = 'UNAUTHORIZED_ROLE_ASSIGNMENT';
    error.statusCode = 403;
    throw error;
  }

  // Resolve assigned Department (handles ObjectId hex, department code, or department name)
  const rawDept =
    reviewData.departmentId ||
    reviewData.department ||
    accessReq.departmentId ||
    accessReq.department;
  const assignedDepartmentId = await resolveDepartmentObjectId(rawDept);

  const assignedJobRole = reviewData.jobRole || accessReq.jobRole || '';
  const assignedReportsToIds = Array.isArray(reviewData.reportsToIds)
    ? reviewData.reportsToIds.filter(
        (id) => mongoose.Types.ObjectId.isValid(id) && /^[0-9a-fA-F]{24}$/.test(String(id))
      )
    : [];
  const assignedCapacity = reviewData.weeklyCapacityHours ?? reviewData.capacity ?? 40;

  // Generate 32-byte secure invite token with 48h expiry
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

  // Upsert or activate Person
  let user = await Person.findOne({ email: accessReq.email });
  let reactivate = null;
  if (!user) {
    user = new Person({
      name: accessReq.name,
      email: accessReq.email,
      role: assignedRole,
      jobRole: assignedJobRole,
      // The job role's steps, so the plan grid and autofill offer this person straight away.
      workPreferences: getDefaultPreferencesForJobRole(assignedJobRole),
      departmentId: assignedDepartmentId,
      reportsToIds: assignedReportsToIds,
      weeklyCapacityHours: assignedCapacity,
      status: 'active',
      mustSetPassword: true,
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: expiresAt,
    });
  } else {
    // Role and status: changePersonAccess, after the other fields are saved.
    reactivate = { role: assignedRole, status: 'active' };
    if (user.jobRole !== assignedJobRole || !user.workPreferences?.length) {
      user.workPreferences = getDefaultPreferencesForJobRole(assignedJobRole);
    }
    user.jobRole = assignedJobRole;
    user.departmentId = assignedDepartmentId;
    user.reportsToIds = assignedReportsToIds;
    user.weeklyCapacityHours = assignedCapacity;
    user.mustSetPassword = true;
    user.resetPasswordTokenHash = tokenHash;
    user.resetPasswordExpiresAt = expiresAt;
  }
  await user.save();
  if (reactivate) await changePersonAccess(user, reactivate, adminUser);

  // Sync team-chat membership (active user joins the team channel)
  await syncUserTeamChatMembership(user._id).catch(() => {});

  // Update AccessRequest
  accessReq.status = 'approved';
  accessReq.reviewedBy = adminUser._id;
  accessReq.reviewedAt = new Date();
  accessReq.assignedRole = assignedRole;
  accessReq.assignedJobRole = assignedJobRole;
  accessReq.assignedDepartmentId = assignedDepartmentId;
  accessReq.assignedReportsToIds = assignedReportsToIds;
  accessReq.assignedCapacity = assignedCapacity;
  accessReq.inviteTokenHash = tokenHash;
  accessReq.inviteExpiresAt = expiresAt;
  await accessReq.save();

  // Send single-use 48-hour set-password invitation
  const setPasswordUrl = `${env.FRONTEND_URL}/set-password?token=${rawToken}`;
  await sendEmail({
    to: accessReq.email,
    template: 'accessApproved',
    data: { name: accessReq.name, setPasswordUrl, hours: 48 },
  });

  // Record ActivityEvent
  await logActivity({
    entityType: 'access_request',
    entityId: accessReq._id,
    actor: adminUser,
    action: 'access_request.approved',
    fromStatus: 'pending',
    toStatus: 'approved',
    metadata: {
      userId: user._id,
      assignedRole,
      jobRole: assignedJobRole,
      departmentId: assignedDepartmentId,
    },
  });

  return {
    accessRequest: accessReq,
    user,
    inviteSent: true,
    inviteLink: setPasswordUrl,
    inviteToken: rawToken,
  };
}

export async function rejectAccessRequest(id, reason, adminUser) {
  if (!hasPermission(adminUser, 'user.approve')) {
    const error = new Error('Only administrators can reject access requests');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  const accessReq = await AccessRequest.findById(id);
  if (!accessReq) {
    const error = new Error('Access request not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const fromStatus = accessReq.status;
  accessReq.status = 'rejected';
  accessReq.rejectReason = reason;
  accessReq.reviewedBy = adminUser._id;
  accessReq.reviewedAt = new Date();
  await accessReq.save();

  // Send rejection email
  await sendEmail({ to: accessReq.email, template: 'accessRejected', data: { name: accessReq.name, reason } });

  // Record ActivityEvent
  await logActivity({
    entityType: 'access_request',
    entityId: accessReq._id,
    actor: adminUser,
    action: 'access_request.rejected',
    fromStatus,
    toStatus: 'rejected',
    metadata: { reason },
  });

  return accessReq;
}

export async function requestInfoForAccess(id, question, adminUser) {
  if (!hasPermission(adminUser, 'user.approve')) {
    const error = new Error('Only administrators can request info on access requests');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  const accessReq = await AccessRequest.findById(id);
  if (!accessReq) {
    const error = new Error('Access request not found');
    error.code = 'NOT_FOUND';
    error.statusCode = 404;
    throw error;
  }

  const fromStatus = accessReq.status;
  accessReq.status = 'info_needed';
  accessReq.infoQuestion = question;
  accessReq.reviewedBy = adminUser._id;
  accessReq.reviewedAt = new Date();
  await accessReq.save();

  await sendEmail({ to: accessReq.email, template: 'accessInfoNeeded', data: { name: accessReq.name, question } });

  // Record ActivityEvent
  await logActivity({
    entityType: 'access_request',
    entityId: accessReq._id,
    actor: adminUser,
    action: 'access_request.info_requested',
    fromStatus,
    toStatus: 'info_needed',
    metadata: { question },
  });

  return accessReq;
}

export async function bulkApproveAccessRequests({ requestIds, defaultRole, defaultCapacity }, adminUser, ip) {
  if (!hasPermission(adminUser, 'user.approve')) {
    const error = new Error('Only administrators can bulk approve access requests');
    error.code = 'FORBIDDEN';
    error.statusCode = 403;
    throw error;
  }

  if (!Array.isArray(requestIds) || requestIds.length === 0) {
    const error = new Error('requestIds array is required and must not be empty');
    error.statusCode = 400;
    throw error;
  }

  const results = [];
  for (const id of requestIds) {
    try {
      const res = await approveAccessRequest(
        id,
        {
          assignedRole: defaultRole,
          weeklyCapacityHours: defaultCapacity,
        },
        adminUser,
        ip
      );
      results.push({ id, success: true, email: res.accessRequest.email });
    } catch (err) {
      results.push({ id, success: false, error: err.message });
    }
  }

  return results;
}
