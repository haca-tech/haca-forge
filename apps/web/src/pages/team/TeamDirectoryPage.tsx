import React, { useState, useEffect, useMemo } from 'react';
import { dueDayText } from '../../lib/dueDay';
import { Link } from 'react-router-dom';
import {
  Users,
  Search,
  ArrowUpDown,
  AlertTriangle,
  ChevronRight,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { TEAM_DIRECTORY_KEY, WORK_STALE_MS } from '../../lib/workQueries';
import { OverdueChip } from '../../components/OverdueChip';
import { InviteUserDialog } from './InviteUserDialog';
import { roleClass } from '../../lib/statusTone';
import { BandChip, countsText, type WorkloadFigures } from '../../lib/workload';
import { Avatar } from '../../components/Avatar';
import { ROLE_LABELS, ROLE_KEYS } from '@mmp/shared';
import { useAccess } from '../../lib/access';
import { cannotOwnSteps } from '../../components/StepOwnerWarning';

import { DataLoader } from '../../components/DataLoader';
interface DirectoryMember {
  _id: string;
  name: string;
  preferredName?: string;
  avatarUrl?: string | null;
  role: string;
  jobRole?: string;
  department?: { _id: string; name: string } | null;
  status: string;
  /** Workload (step counts). */
  workload?: WorkloadFigures;
  currentStep?: {
    workItemId: string;
    title: string;
    stageKey: string;
    status: string;
    dueDate?: string | null;
    isLate?: boolean;
  } | null;
  counts: {
    inProgress: number;
    waitingApproval: number;
  };
}

export const TeamDirectoryPage: React.FC = () => {
  const access = useAccess();
  const isAdmin = access.can('user.manage');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);


  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [bandFilter, setBandFilter] = useState('all');

  // Whitelist Sorting ONLY: name, department, jobRole, load
  const [sortBy, setSortBy] = useState<'name' | 'department' | 'jobRole'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Phase PERF: cached (30 s) and refreshed by work:changed; the search applies after a short pause.
  const [appliedSearch, setAppliedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const directoryParams = useMemo(() => {
    const params = new URLSearchParams();
    if (appliedSearch) params.set('search', appliedSearch);
    if (roleFilter !== 'all') params.set('role', roleFilter);
    if (deptFilter !== 'all') params.set('departmentId', deptFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (bandFilter !== 'all') params.set('loadBand', bandFilter);
    params.set('sortBy', sortBy);
    params.set('sortDir', sortDir);
    return params.toString();
  }, [appliedSearch, roleFilter, deptFilter, statusFilter, bandFilter, sortBy, sortDir]);
  const directory = useQuery({
    queryKey: [...TEAM_DIRECTORY_KEY, directoryParams],
    queryFn: () =>
      apiFetch<{ success: boolean; data: { items: DirectoryMember[]; pagination: any } }>(`/api/team?${directoryParams}`).then(
        (res) => res.data.items || []
      ),
    staleTime: WORK_STALE_MS,
    placeholderData: keepPreviousData,
  });
  const members: DirectoryMember[] = directory.data || [];
  const loading = directory.isPending;
  const error = directory.error ? (directory.error as Error).message || 'Failed to load team directory' : null;
  const fetchDirectory = () => void directory.refetch();

  // Distinct departments for filter
  const departments = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => {
      if (m.department?._id && m.department?.name) {
        map.set(m.department._id, m.department.name);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [members]);


  return (
    <div className="max-w-7xl mx-auto pb-16 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink">
              Team Directory
            </h1>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-white/70 text-ui-text">
              {members.length} members
            </span>
          </div>
          <p className="text-[15px] text-ui-muted mt-1.5 max-w-[70ch]">
            View and manage team members, assignments, workload, and individual profiles
          </p>
          {/* Always mounted so screen readers announce the message when it appears; no height when empty. */}
          <div role="status" aria-live="polite">
            {notice && (
              <p className="mt-3 max-w-[70ch] status-tint status-approved rounded-ui-card px-4 py-3 text-[13px] font-medium">
                {notice}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchDirectory}
            className="ui-btn ui-btn-secondary bg-transparent h-11"
            title="Refresh Directory"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setInviteOpen(true);
              }}
              className="ui-btn ui-btn-primary h-11"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Invite user
            </button>
          )}
        </div>
      </div>

      {isAdmin && inviteOpen && (
        <InviteUserDialog
          onClose={() => setInviteOpen(false)}
          onInvited={(message) => {
            setInviteOpen(false);
            setNotice(message);
            fetchDirectory();
          }}
        />
      )}

      {/* Filter and Search Bar */}
      <div className="glass-panel rounded-ui-panel p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Text Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-ui-muted absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, job role, skills..."
              aria-label="Search name, job role, skills"
              className="ui-input w-full pl-10 pr-3"
            />
          </div>

          {/* Role Filter */}
          <div>
            <select
              aria-label="Role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="ui-select w-full"
            >
              <option value="all">All Roles</option>
              {ROLE_KEYS.map((rk) => (
                <option key={rk} value={rk}>
                  {ROLE_LABELS[rk]}
                </option>
              ))}
            </select>
          </div>

          {/* Department Filter */}
          {(departments.length > 0 || deptFilter !== 'all') && (
            <div>
              <select
                aria-label="Department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="ui-select w-full"
              >
                <option value="all">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Load Band Filter */}
          <div>
            <select
              aria-label="Workload band"
              value={bandFilter}
              onChange={(e) => setBandFilter(e.target.value)}
              className="ui-select w-full"
            >
              <option value="all">All bands</option>
              <option value="Available">Available</option>
              <option value="Busy">Busy</option>
              <option value="Over">Over</option>
            </select>
          </div>
        </div>

        {/* Secondary Toggles & Whitelist Sorting */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ui-line">
          <div className="flex items-center gap-4 flex-wrap">
            {/* Status Filter */}
            <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-ui-muted font-medium">
              <span>Status:</span>
              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                aria-pressed={statusFilter === 'active'}
                className={`h-11 px-4 rounded-full text-[13px] font-semibold border transition-colors ${
                  statusFilter === 'active' ? 'bg-ui-ink text-white border-transparent' : 'bg-white/60 text-ui-text border-ui-line hover:bg-white'
                }`}
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('suspended')}
                aria-pressed={statusFilter === 'suspended'}
                className={`h-11 px-4 rounded-full text-[13px] font-semibold border transition-colors ${
                  statusFilter === 'suspended' ? 'bg-ui-ink text-white border-transparent' : 'bg-white/60 text-ui-text border-ui-line hover:bg-white'
                }`}
              >
                Suspended
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                aria-pressed={statusFilter === 'all'}
                className={`h-11 px-4 rounded-full text-[13px] font-semibold border transition-colors ${
                  statusFilter === 'all' ? 'bg-ui-ink text-white border-transparent' : 'bg-white/60 text-ui-text border-ui-line hover:bg-white'
                }`}
              >
                All
              </button>
            </div>

          </div>

          {/* Whitelist Sorting Dropdown */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-ui-muted font-semibold flex items-center gap-1">
              <ArrowUpDown className="w-3.5 h-3.5" />
              Sort:
            </span>
            <select
              aria-label="Sort by"
              value={`${sortBy}_${sortDir}`}
              onChange={(e) => {
                const [field, dir] = e.target.value.split('_');
                setSortBy(field as any);
                setSortDir(dir as any);
              }}
              className="ui-select"
            >
              <option value="name_asc">Name (A – Z)</option>
              <option value="name_desc">Name (Z – A)</option>
              <option value="department_asc">Department</option>
              <option value="jobRole_asc">Job Role</option>
            </select>
          </div>
        </div>
      </div>

      {/* Directory Grid & Cards */}
      {loading ? (
        <DataLoader className="py-16" label="Loading team directory..." />
      ) : error ? (
        <div className="p-8 text-center space-y-3 rounded-ui-card status-tint status-changes">
          <AlertTriangle className="w-8 h-8 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">Failed to load directory</h3>
          <p className="text-xs text-ui-muted max-w-sm mx-auto">{error}</p>
          <button
            type="button"
            onClick={fetchDirectory}
            className="ui-btn ui-btn-primary h-11"
          >
            Try Again
          </button>
        </div>
      ) : members.length === 0 ? (
        <div className="glass-card p-12 text-center space-y-2">
          <Users className="w-8 h-8 text-ui-muted mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">No team members found</h3>
          <p className="text-xs text-ui-muted">
            Try adjusting your search query, status or role filters.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {members.map((member) => {
            const roleLabel = ROLE_LABELS[member.role as keyof typeof ROLE_LABELS] || member.role;
            const displayName = member.preferredName
              ? `${member.preferredName} (${member.name})`
              : member.name;

            return (
              <div
                key={member._id}
                className="glass-card p-5 flex flex-col justify-between space-y-4 group"
              >
                {/* Header: Avatar, Name, Role */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      url={member.avatarUrl}
                      name={member.name}
                      size="md"
                      className="border border-slate-200/80 shadow-2xs"
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-ui-ink truncate">
                        <Link
                          to={`/team/${member._id}`}
                          title={displayName}
                          className="inline-flex items-center min-h-[44px] -my-3 hover:underline underline-offset-4 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ui-ink focus-visible:ring-offset-2"
                        >
                        {displayName}
                        </Link>
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className={`role-badge ${roleClass(member.role)} text-[10px] font-extrabold px-2 py-0.5`}>
                          {roleLabel}
                        </span>
                        {member.jobRole && (
                          <span className="text-[10px] font-semibold text-ui-muted">
                            • {member.jobRole}
                          </span>
                        )}
                        {member.status === 'active' && cannotOwnSteps(member.role, member.jobRole) && (
                          <span
                            className="status-chip status-changes text-[10px]"
                            title="An Executive without a worker job role (Writer, Cinematographer, Graphic Designer, Video Editor, All Rounder) can't own any step: the plan grid never offers them."
                            data-testid="cannot-own-steps"
                          >
                            Can’t own steps
                          </span>
                        )}
                      </div>
                      {member.department?.name && (
                        <p className="text-[11px] text-ui-muted font-medium truncate mt-0.5">
                          {member.department.name}
                        </p>
                      )}
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      member.status === 'active'
                        ? 'status-tint status-approved'
                        : 'status-tint status-not-started'
                    }`}
                  >
                    {member.status}
                  </span>
                </div>

                {/* Workload (step counts) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ui-line text-xs" data-testid="dir-workload">
                  <span className="text-ui-ink">{member.workload ? countsText(member.workload) : '—'}</span>
                  <BandChip band={member.workload?.band} />
                </div>

                {/* 'Now' Active Step Indicator */}
                <div className="p-3 rounded-xl bg-white/60 text-xs space-y-1">
                  <span className="text-xs font-medium text-ui-muted block">
                    Now Working On
                  </span>
                  {member.currentStep ? (
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-white text-ui-text">
                          {member.currentStep.stageKey}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">
                          {member.currentStep.title}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-ui-muted mt-1">
                        <span>
                          Due:{' '}
                          {member.currentStep.dueDate
                            ? dueDayText(member.currentStep.dueDate)
                            : '—'}
                        </span>
                        {member.currentStep.isLate && (
                          <OverdueChip deadline={member.currentStep.dueDate} className="px-1.5 py-0.5" />
                        )}
                      </div>
                    </div>
                  ) : (
                    <span className="text-ui-muted italic">No active deliverable</span>
                  )}
                </div>

                {/* Operational Counts & View Profile CTA */}
                <div className="flex items-center justify-between pt-2 border-t border-ui-line">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      title="In Progress"
                      className="status-chip status-in-progress px-2 py-0.5 font-semibold"
                    >
                      {member.counts.inProgress} in prog
                    </span>
                    <span
                      title="Waiting for Approval"
                      className="status-chip status-waiting px-2 py-0.5 font-semibold"
                    >
                      {member.counts.waitingApproval} wait
                    </span>
                  </div>

                  <Link
                    to={`/team/${member._id}`}
                    className="inline-flex items-center gap-1 min-h-[44px] px-2 -mr-2 text-[13px] font-semibold text-ui-ink hover:underline underline-offset-4 rounded-full"
                  >
                    Profile
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
