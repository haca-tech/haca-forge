import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { app } from '../src/server.js';
import { Person } from '../src/modules/people/model.js';
import { Department } from '../src/modules/departments/model.js';
import { Profile } from '../src/modules/referenceData/profile.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { AssignmentOverride } from '../src/modules/assignment/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { recommendAssignee } from '../src/modules/assignment/service.js';
import { workloadOfPerson } from '../src/modules/workload/service.js';
import jwt from 'jsonwebtoken';
import { eligibleStepsFor } from '@mmp/shared';
import { env } from '../src/config/env.js';

const makeToken = (user) =>
  jwt.sign(
    { userId: user._id.toString(), role: user.role, email: user.email },
    env.JWT_SECRET || 'test-secret',
    { expiresIn: '1h' }
  );

describe('Phase 4: Auto-Assignment Engine & Team Workload', () => {
  let adminUser, leadUser, memberDesignA, memberDesignB, memberVideoA;
  let adminToken, leadToken, memberToken;
  let profileHaca;
  let deptDesign, deptVideo;

  beforeAll(async () => {
    const mongoUri =
      process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/marketing_portal_test';
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }

    // Clean test collections
    await AssignmentOverride.deleteMany({});
    await WorkItem.deleteMany({});
    await ActivityEvent.deleteMany({});
    await Person.deleteMany({ email: /@assignment-test\.com$/ });
    await Department.deleteMany({ code: { $in: ['test_design', 'test_video'] } });
    await Profile.deleteMany({ code: 'test_brand_p4' });

    // Seed Profile
    profileHaca = await Profile.create({
      name: 'Test Brand Phase 4',
      code: 'test_brand_p4',
      active: true,
    });

    // Seed Departments
    deptDesign = await Department.findOne({ name: 'Design' });
    if (!deptDesign) {
      deptDesign = await Department.create({
        name: 'Design',
        code: 'test_design',
      });
    }

    deptVideo = await Department.findOne({ name: 'Video Production' });
    if (!deptVideo) {
      deptVideo = await Department.create({
        name: 'Video Production',
        code: 'test_video',
      });
    }

    // Seed Admin
    adminUser = await Person.create({
      name: 'Super Admin P4',
      email: 'admin@assignment-test.com',
      role: 'admin',
      departmentId: deptDesign._id,
      profileAccess: [profileHaca._id],
      status: 'active',
      weeklyCapacityHours: 40,
    });

    // Seed SM Manager
    leadUser = await Person.create({
      name: 'Design Lead P4',
      email: 'lead@assignment-test.com',
      role: 'sm_manager',
      jobRole: 'Social Media Manager',
      departmentId: deptDesign._id,
      profileAccess: [profileHaca._id],
      status: 'active',
      weeklyCapacityHours: 40,
    });

    // Seed Member Design A (Will have 10h allocated -> 25% workload -> Healthy)
    memberDesignA = await Person.create({
      name: 'Designer Alice',
      email: 'alice@assignment-test.com',
      role: 'executive',
      jobRole: 'Graphic Designer',
      departmentId: deptDesign._id,
      profileAccess: [profileHaca._id],
      reportsToIds: [leadUser._id],
      status: 'active',
      weeklyCapacityHours: 40,
    });

    // Seed Member Design B (Will have 36h allocated -> 90% workload -> Overloaded)
    memberDesignB = await Person.create({
      name: 'Designer Bob',
      email: 'bob@assignment-test.com',
      role: 'executive',
      jobRole: 'Graphic Designer',
      departmentId: deptDesign._id,
      profileAccess: [profileHaca._id],
      reportsToIds: [leadUser._id],
      status: 'active',
      weeklyCapacityHours: 40,
    });

    // Seed Member Video A
    memberVideoA = await Person.create({
      name: 'Editor Charlie',
      email: 'charlie@assignment-test.com',
      role: 'executive',
      jobRole: 'Video Editor',
      departmentId: deptVideo._id,
      profileAccess: [profileHaca._id],
      status: 'active',
      weeklyCapacityHours: 40,
    });

    // Generate tokens
    adminToken = makeToken(adminUser);
    leadToken = makeToken(leadUser);
    memberToken = makeToken(memberDesignA);

    // Seed initial work items for memberDesignA (10h)
    await WorkItem.create({
      profileId: profileHaca._id,
      title: 'Alice Task 1',
      workType: 'Ad Creative',
      departmentId: deptDesign._id,
      ownerId: memberDesignA._id,
      deadline: new Date('2026-11-15'),
      estimatedEffortHrs: 10,
      status: 'In Progress',
      priority: 'Medium',
      createdBy: leadUser._id,
    });

    // Seed initial work items for memberDesignB (36h -> Overloaded)
    await WorkItem.create({
      profileId: profileHaca._id,
      title: 'Bob Heavy Task 1',
      workType: 'Carousel',
      departmentId: deptDesign._id,
      ownerId: memberDesignB._id,
      deadline: new Date('2026-11-10'),
      estimatedEffortHrs: 20,
      status: 'In Progress',
      priority: 'High',
      createdBy: leadUser._id,
    });

    await WorkItem.create({
      profileId: profileHaca._id,
      title: 'Bob Heavy Task 2',
      workType: 'Landing Page',
      departmentId: deptDesign._id,
      ownerId: memberDesignB._id,
      deadline: new Date('2026-11-12'),
      estimatedEffortHrs: 16,
      status: 'In Progress',
      priority: 'Medium',
      createdBy: leadUser._id,
    });
  });

  afterAll(async () => {
    await AssignmentOverride.deleteMany({});
    await WorkItem.deleteMany({});
    await ActivityEvent.deleteMany({});
    await Person.deleteMany({ email: /@assignment-test\.com$/ });
    await Department.deleteMany({ code: { $in: ['test_design', 'test_video'] } });
    await Profile.deleteMany({ code: 'test_brand_p4' });
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  // ==========================================
  // Part A: Workload Metric Calculation & Capacity Bands
  // ==========================================
  describe('Workload (step counts)', () => {
    it('Alice: one step in progress, due (overdue counts), Available', async () => {
      const w = await workloadOfPerson(memberDesignA);
      expect(w).toMatchObject({ inProgress: 1, dueThisWeek: 1, limit: 4, band: 'Available' });
      expect(Object.keys(w)).not.toEqual(expect.arrayContaining(['workloadPct', 'allocatedHours', 'availableHours']));
    });

    it('Bob: two steps in progress and due', async () => {
      expect(await workloadOfPerson(memberDesignB)).toMatchObject({ inProgress: 2, dueThisWeek: 2, band: 'Available' });
    });

    it('excludes Approved and Published items from active workload', async () => {
      await WorkItem.create({
        profileId: profileHaca._id,
        title: 'Alice Completed Task',
        workType: 'Ad Creative',
        departmentId: deptDesign._id,
        ownerId: memberDesignA._id,
        deadline: new Date('2026-11-05'),
        estimatedEffortHrs: 15,
        status: 'Approved',
        priority: 'Medium',
        createdBy: leadUser._id,
      });
      expect(await workloadOfPerson(memberDesignA)).toMatchObject({ inProgress: 1, dueThisWeek: 1 });
    });
  });

  // ==========================================
  // Part B: Auto-Assignment Recommendation Engine
  // ==========================================
  describe('Auto-Assignment Recommendation Engine', () => {
    it('recommends least-loaded candidate in department and provides explainable rationale', async () => {
      const rec = await recommendAssignee(
        {
          departmentId: deptDesign._id.toString(),
          workType: 'Ad Creative',
          profileId: profileHaca._id.toString(),
          estimatedEffortHrs: 6,
        },
        leadUser
      );

      expect(rec.recommendedPerson).toBeDefined();
      expect(rec.recommendedPerson._id.toString()).toBe(memberDesignA._id.toString());
      expect(rec.isOverloadWarning).toBe(false);
      expect(rec.rationale).toContain('Designer Alice');
      // Step counts, not hours or percentages (Simple workload).
      expect(rec.rationale).toMatch(/Fewest due this week \(\d+\), \d+ in progress/);
      expect(rec.rationale).not.toMatch(/%|h|hours|bandwidth/);
    });

    it('strictly excludes admin users from candidate recommendation pool', async () => {
      const rec = await recommendAssignee(
        {
          departmentId: deptDesign._id.toString(),
          workType: 'Ad Creative',
          profileId: profileHaca._id.toString(),
        },
        leadUser
      );

      const candidateIds = rec.candidatePool.map((c) => c.person._id.toString());
      expect(candidateIds).not.toContain(adminUser._id.toString());
    });

    it('recommends candidate by mapping workType to department when departmentId is omitted', async () => {
      // Map 'Reel' -> video_production
      const rec = await recommendAssignee(
        {
          workType: 'Reel',
          estimatedEffortHrs: 4,
        },
        leadUser
      );

      expect(rec.recommendedPerson).toBeDefined();
    });

    it('still names someone, with an over-limit warning, when everyone is over their limit', async () => {
      const criteria = { departmentId: deptDesign._id.toString(), workType: 'Ad Creative', profileId: profileHaca._id.toString() };
      const pool = (await recommendAssignee(criteria, leadUser)).candidatePool.map((c) => c.person._id);
      // Everyone in the pool: limit 1 and one step due tomorrow, so this step takes them over.
      await Person.updateMany({ _id: { $in: pool } }, { $set: { activeStepLimit: 1 } });
      const temp = await WorkItem.insertMany(
        pool.map((id) => ({
          profileId: profileHaca._id,
          title: 'Over limit task',
          workType: 'Ad Creative',
          departmentId: deptDesign._id,
          ownerId: id,
          deadline: new Date(Date.now() + 86400000),
          dueDate: new Date(Date.now() + 86400000),
          status: 'In Progress',
          priority: 'High',
          createdBy: leadUser._id,
        }))
      );

      const rec = await recommendAssignee(criteria, leadUser);
      expect(rec.recommendedPerson).toBeDefined();
      expect(rec.isOverloadWarning).toBe(true);
      expect(rec.overLimitWarning).toMatch(/^Over limit: .+ has \d+ due this week\.$/);
      expect(rec.rationale).toContain(rec.overLimitWarning);

      await WorkItem.deleteMany({ _id: { $in: temp.map((t) => t._id) } });
      await Person.updateMany({ _id: { $in: pool } }, { $unset: { activeStepLimit: 1 } });
    });
  });

  // ==========================================
  // Part C: Assignment Override Tracking
  // ==========================================
  describe('Assignment Override Logging', () => {
    it('records an assignment override when choosing someone other than recommendation', async () => {
      // Create work item initially unassigned or with Alice
      const item = await WorkItem.create({
        profileId: profileHaca._id,
        title: 'Special VIP Brochure',
        workType: 'Ad Creative',
        departmentId: deptDesign._id,
        ownerId: memberDesignA._id,
        deadline: new Date('2026-11-25'),
        estimatedEffortHrs: 8,
        status: 'Not Started',
        priority: 'High',
        createdBy: leadUser._id,
      });

      const res = await request(app)
        .post('/api/assignment/override')
        .set('Authorization', `Bearer ${leadToken}`)
        .send({
          workItemId: item._id.toString(),
          recommendedPersonId: memberDesignA._id.toString(),
          chosenPersonId: memberDesignB._id.toString(),
          reason: 'Bob has specialized luxury branding expertise required for this VIP brochure',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.chosenPersonId.toString()).toBe(memberDesignB._id.toString());
      expect(res.body.data.overriddenById.toString()).toBe(leadUser._id.toString());

      // Verify workItem owner updated
      const updatedItem = await WorkItem.findById(item._id);
      expect(updatedItem.ownerId.toString()).toBe(memberDesignB._id.toString());

      // Verify ActivityEvent logged
      const activity = await ActivityEvent.findOne({
        action: 'assignment.overridden',
      });
      expect(activity).toBeDefined();
      expect(activity.metadata.fromPersonId.toString()).toBe(memberDesignA._id.toString());
      expect(activity.metadata.toPersonId.toString()).toBe(memberDesignB._id.toString());
    });

    it('rejects assignment override from unauthorized team member without permission', async () => {
      const res = await request(app)
        .post('/api/assignment/override')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({
          workItemId: new mongoose.Types.ObjectId().toString(),
          recommendedPersonId: memberDesignA._id.toString(),
          chosenPersonId: memberDesignB._id.toString(),
          reason: 'Unauthorized attempt',
        });

      expect(res.status).toBe(403);
    });

    it('lists historical overrides via GET /api/assignment/overrides', async () => {
      const res = await request(app)
        .get('/api/assignment/overrides')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0].reason).toContain('luxury branding');
    });
  });

  // ==========================================
  // Part D: Team Workload Aggregation Endpoint
  // ==========================================
  describe('GET /api/workload (Team Workload Monitor)', () => {
    it('returns people with step counts and bands, sorted by name, and the band summary', async () => {
      const res = await request(app)
        .get('/api/workload')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const { bands, people } = res.body.data;
      expect(bands.available + bands.busy + bands.over).toBe(people.length);
      const bob = people.find((p) => p._id === memberDesignB._id.toString());
      expect(bob.inProgress).toBe(2);
      expect(bob.dueThisWeek).toBeGreaterThanOrEqual(2);
      expect(['Available', 'Busy', 'Over']).toContain(bob.band);
      const names = people.map((p) => p.name);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
      expect(JSON.stringify(res.body.data)).not.toMatch(/workloadPct|allocatedHours|capacityHours|overallAvgWorkload/);
    });

    it('filters by job role and search', async () => {
      const res = await request(app)
        .get('/api/workload?q=Bob')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.people.every((p) => /bob/i.test(p.name))).toBe(true);
    });

    it('allows Team Lead to view their team workload', async () => {
      const res = await request(app)
        .get('/api/workload')
        .set('Authorization', `Bearer ${leadToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data.people)).toBe(true);
      // This "lead" is an SM Manager: sees the workload, cannot change limits.
      expect(res.body.data.canEditLimit).toBe(false);
    });
  });

  // ==========================================
  // Part E: Content Flow Delta: Stage Work Items & Work Preferences
  // ==========================================
  describe('Content Flow Delta: Stage Work Items vs Standalone Department Rule', () => {
    let scriptShooterMember, crossDeptEditor;

    beforeAll(async () => {
      // Create cross-department test users with explicit work preferences
      scriptShooterMember = await Person.create({
        name: 'Shooter Sam',
        email: 'sam.shooter@assignment-test.com',
        role: 'executive',
        jobRole: 'All Rounder',
        departmentId: deptDesign._id, // in Design dept, but has Shoot & Script preferences
        profileAccess: [profileHaca._id],
        workPreferences: ['Shoot', 'Script'],
        status: 'active',
        weeklyCapacityHours: 40,
      });

      crossDeptEditor = await Person.create({
        name: 'Editor Emma',
        email: 'emma.editor@assignment-test.com',
        role: 'executive',
        jobRole: 'Video Editor',
        departmentId: deptVideo._id,
        profileAccess: [profileHaca._id],
        workPreferences: ['Edit'],
        status: 'active',
        weeklyCapacityHours: 40,
      });

      // Update Alice with Design and Content preferences
      await Person.findByIdAndUpdate(memberDesignA._id, {
        jobRole: 'All Rounder',
        workPreferences: ['Design', 'Content'],
      });
    });

    it('matches candidates by Person.workPreferences plus brand access when stageKey is provided, ignoring department', async () => {
      // Ask for "Edit" stage on a design or unspecified work type
      const rec = await recommendAssignee(
        {
          stageKey: 'Edit',
          profileId: profileHaca._id.toString(),
          estimatedEffortHrs: 4,
        },
        leadUser
      );

      expect(rec.recommendedPerson).toBeDefined();
      expect(rec.stageKey).toBe('Edit');
      // The owner rule's eligibility: the job role sets it, preferences only narrow it (Emma
      // prefers Edit; Charlie set no preferences, so he is not narrowed out). Workload picks one of
      // the pool: someone who can take Edit (any eligible editor in the shared test database).
      expect(eligibleStepsFor(rec.recommendedPerson)).toContain('Edit');
      expect(rec.candidatePool.map((c) => String(c._id))).toContain(String(rec.recommendedPerson._id));

      // The pool holds both Video Editors and NOT Alice (a Graphic Designer cannot own Edit).
      const candidateNames = rec.candidatePool.map((c) => c.person.name);
      expect(candidateNames).toEqual(expect.arrayContaining(['Editor Emma', 'Editor Charlie']));
      expect(candidateNames).not.toContain('Designer Alice');
    });

    it('recommends across departments based on stage preference (e.g. Shoot done by member in Design dept)', async () => {
      const rec = await recommendAssignee(
        {
          stageKey: 'Shoot',
          profileId: profileHaca._id.toString(),
          estimatedEffortHrs: 5,
        },
        leadUser
      );

      expect(rec.recommendedPerson).toBeDefined();
      expect(rec.recommendedPerson.name).toBe('Shooter Sam');
      expect(rec.rationale).toContain('matched work preference "Shoot"');
    });

    it('infers stageKey and profileId from workItemId when workItemId is passed', async () => {
      const stageWorkItem = await WorkItem.create({
        profileId: profileHaca._id,
        title: 'Content Stage for Banner',
        workType: 'Static Post',
        stageKey: 'Content',
        departmentId: deptDesign._id,
        ownerId: leadUser._id,
        deadline: new Date('2026-11-28'),
        estimatedEffortHrs: 3,
        status: 'Not Started',
        createdBy: leadUser._id,
      });

      const rec = await recommendAssignee(
        {
          workItemId: stageWorkItem._id.toString(),
          estimatedEffortHrs: 3,
        },
        leadUser
      );

      expect(rec.recommendedPerson).toBeDefined();
      expect(rec.stageKey).toBe('Content');
      // Alice has 'Content' preference
      expect(rec.recommendedPerson.name).toBe('Designer Alice');
      expect(rec.rationale).toContain('matched work preference "Content"');
    });

    it('keeps the department rule for standalone work items (no stageKey)', async () => {
      // Standalone workType: 'Ad Creative' -> resolves to deptDesign
      const rec = await recommendAssignee(
        {
          workType: 'Ad Creative',
          profileId: profileHaca._id.toString(),
          estimatedEffortHrs: 4,
        },
        leadUser
      );

      expect(rec.recommendedPerson).toBeDefined();
      expect(rec.stageKey).toBeNull();
      // Candidates must come from deptDesign
      expect(rec.candidatePool.every((c) => c.person.departmentId?.toString() === deptDesign._id.toString())).toBe(true);
      expect(rec.rationale).toContain('Design');
    });
  });
});
