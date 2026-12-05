import { getStepStatusLabel, INTERVAL_KIND_LABELS, PAUSE_REASON_LABELS, PHONE_VERIFICATION_REQUIRED } from '@mmp/shared';
import { dueDayText } from '../../lib/dueDay';
import React, { useState, useEffect, useRef } from 'react';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  AlertTriangle,
  Star,
  Mail,
  Phone,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  Info,
  Pencil,
  Lock,
  CheckCircle2,
  Camera,
  X,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  LabelList,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { displayStatus, statusClass, statusTone, roleClass } from '../../lib/statusTone';
import { BandChip, countsText, ownerOptionLabel, useTeamWorkload } from '../../lib/workload';
import { useAuth } from '../../context/AuthContext';
import { TimeLabelChips } from '../../components/TimeLabelChips';
import { DelayReasonNote } from '../../components/DelayReasonNote';
import { Avatar } from '../../components/Avatar';
import { AvatarCropModal } from '../../components/AvatarCropModal';
import { AdminAccountActions } from './AdminAccountActions';
import { DownloadReport, PeriodPicker, ReviewerCards, ReviewerCharts, WorkerCards, WorkerCharts, type PeriodChoice } from './ProfileKpiViews';
import { profileQuery, type ProfileKpiData } from './profileFigures';
import {
  ROLE_LABELS,
  JOB_ROLES,
  formatDuration,
} from '@mmp/shared';
import { promptDialog, toast } from '../../lib/uiFeedback';
import { REQUEST_SENT_TEXT } from '../../lib/requestResult';
import { roleAccess, useAccess } from '../../lib/access';

import { DataLoader } from '../../components/DataLoader';
export const WorkerProfilePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const access = useAccess();
  const teamWorkload = useTeamWorkload(access.can('people.view'));

  // If path is /profile, target person is current logged in user
  const isProfileRoute = location.pathname.startsWith('/profile');
  const targetId = isProfileRoute ? user?._id || user?.id : id;

  const isSelf = user?._id === targetId || user?.id === targetId;
  const isExecutive = access.isReadOnly;
  const isAdmin = access.can('user.manage');
  const isCreativeHead = access.can('people.manage_operational') && !access.isSuperuser;
  const isSmManager = access.can('calendar.plan') && !access.isSuperuser;

  // Base Profile & KPIs
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Global Date Range
  const [dateRange, setDateRange] = useState('30d');

  // Tabs
  const [activeTab, setActiveTab] = useState<
    'overview' | 'work' | 'performance' | 'ratings' | 'activity' | 'changes' | 'reviews'
  >('overview');

  // Phase 8: the person's own KPIs for a period (this month, last 3 months, custom).
  const [kpiChoice, setKpiChoice] = useState<PeriodChoice>({ period: 'month' });
  const [kpiData, setKpiData] = useState<ProfileKpiData | null>(null);

  // Tab Data States
  const [overviewData, setOverviewData] = useState<any>(null);
  const [workData, setWorkData] = useState<any>(null);
  const [performanceData, setPerformanceData] = useState<any>(null);
  const [ratingsData, setRatingsData] = useState<any>(null);
  const [activityData, setActivityData] = useState<any>(null);
  const [changesData, setChangesData] = useState<any>(null);

  // Modals
  const [showReassignModal, setShowReassignModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  // Modal keyboard behaviour: focus in on open, Escape closes, Tab stays inside, focus returns.
  const reassignDialogRef = useRef<HTMLDivElement>(null);
  const editOpsDialogRef = useRef<HTMLDivElement>(null);
  const editProfileDialogRef = useRef<HTMLDivElement>(null);
  // The edit dialog closes a moment after a save; the timer is cleared if the page unmounts first.
  const closeEditTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (closeEditTimer.current) clearTimeout(closeEditTimer.current);
  }, []);
  useDialogFocus(reassignDialogRef, showReassignModal, () => setShowReassignModal(false));
  useDialogFocus(editOpsDialogRef, showEditModal, () => setShowEditModal(false));
  useDialogFocus(editProfileDialogRef, showEditProfileModal, () => setShowEditProfileModal(false));
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  // Result message from the admin account actions (change role, reset password, force logout).
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  useEffect(() => setAccountNotice(null), [targetId]);
  const [expandedWorkItemId, setExpandedWorkItemId] = useState<string | null>(null);

  // Edit Profile Form State
  const [profileForm, setProfileForm] = useState({
    name: '',
    preferredName: '',
    email: '',
    phone: '',
    whatsappNumber: '',
    sameAsPhone: true,
    about: '',
    languages: [] as string[],
    skills: [] as string[],
  });

  const [languageInput, setLanguageInput] = useState('');
  const [skillInput, setSkillInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Phone OTP Verification State
  const [initialPhone, setInitialPhone] = useState('');
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [phoneVerificationToken, setPhoneVerificationToken] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccess, setOtpSuccess] = useState<string | null>(null);
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null);
  // A new number needs a code only while PHONE_VERIFICATION_REQUIRED is on (off for now).
  const needsCode = PHONE_VERIFICATION_REQUIRED && !isPhoneVerified;

  useEffect(() => {
    if (otpCountdown <= 0) return;
    const timer = setInterval(() => {
      setOtpCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCountdown]);

  // Form states for Edit Details Modal
  const [editForm, setEditForm] = useState({
    jobRole: '',
    departmentId: '',
    activeStepLimit: 4,
    workPreferences: [] as string[],
    reason: '',
  });

  // Reassign state
  const [allWorkers, setAllWorkers] = useState<any[]>([]);
  const [targetAssigneeId, setTargetAssigneeId] = useState('');
  const [reassigning, setReassigning] = useState(false);

  // Fetch base profile
  const fetchBaseProfile = async () => {
    if (!targetId) return;
    try {
      setLoading(true);
      setError(null);
      const res = await apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}`);
      setProfile(res.data);
      setEditForm({
        jobRole: res.data.jobRole || '',
        departmentId: res.data.department?._id || '',
        activeStepLimit: res.data.activeStepLimit || 4,
        workPreferences: res.data.workPreferences || [],
        reason: '',
      });
    } catch (err: any) {
      setError(err?.message || 'Profile not found');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBaseProfile();
  }, [targetId]);

  // Phase 8: profile KPIs (cards, charts, review section) for the chosen period.
  useEffect(() => {
    if (!targetId || !profile) return;
    let alive = true;
    apiFetch<{ success: boolean; data: ProfileKpiData }>(`/api/team/${targetId}/kpis?${profileQuery(kpiChoice)}`)
      .then((res) => alive && setKpiData(res.data && res.data.period ? res.data : null))
      .catch(() => alive && setKpiData(null));
    return () => {
      alive = false;
    };
  }, [targetId, profile, kpiChoice]);

  // Load Tab specific data
  useEffect(() => {
    if (!targetId || !profile) return;

    if (activeTab === 'overview') {
      apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}/overview`)
        .then((res) => setOverviewData(res.data))
        .catch(() => {});
    } else if (activeTab === 'work') {
      apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}/work`)
        .then((res) => setWorkData(res.data))
        .catch(() => {});
    } else if (activeTab === 'performance') {
      apiFetch<{ success: boolean; data: any }>(
        `/api/team/${targetId}/performance?range=${dateRange}`
      )
        .then((res) => setPerformanceData(res.data))
        .catch(() => {});
    } else if (activeTab === 'ratings') {
      apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}/ratings`)
        .then((res) => setRatingsData(res.data))
        .catch(() => {});
    } else if (activeTab === 'activity') {
      apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}/activity`)
        .then((res) => setActivityData(res.data))
        .catch(() => {});
    } else if (activeTab === 'changes' && (isAdmin || isCreativeHead)) {
      apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}/changes`)
        .then((res) => setChangesData(res.data))
        .catch(() => {});
    }
  }, [targetId, profile, activeTab, dateRange]);

  // Fetch worker list for reassign modal
  useEffect(() => {
    if (showReassignModal) {
      apiFetch<{ success: boolean; data: { items: any[] } }>('/api/team?limit=100')
        .then((res) => {
          setAllWorkers(res.data.items.filter((w) => w._id !== targetId));
        })
        .catch(() => {});
    }
  }, [showReassignModal, targetId]);

  if (loading) {
    return (
      <DataLoader variant="page" label="Loading worker profile..." />
    );
  }

  if (error || !profile) {
    return (
      <div className="glass-card max-w-xl mx-auto my-16 p-8 text-center space-y-4">
        <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Profile Not Found</h2>
        <p className="text-xs text-ui-muted">
          The requested team member profile is not accessible or does not exist.
        </p>
        <button
          type="button"
          onClick={() => navigate('/team')}
          className="ui-btn ui-btn-primary h-11"
        >
          Return to Team Directory
        </button>
      </div>
    );
  }

  const roleLabel = ROLE_LABELS[profile.role as keyof typeof ROLE_LABELS] || profile.role;
  const displayName = profile.preferredName
    ? `${profile.preferredName} (${profile.name})`
    : profile.name;

  const profileAccess = roleAccess(profile.role);
  const isWorkerRole = profileAccess.isOwnScope;
  const isSmOrCreativeRole = !profileAccess.isSuperuser && (profileAccess.can('calendar.plan') || profileAccess.can('review.decide'));

  // Available tabs based on viewed role
  const availableTabs: Array<{ id: any; label: string }> = [
    { id: 'overview', label: 'Overview' },
  ];

  if (isWorkerRole) {
    availableTabs.push(
      { id: 'work', label: 'Work' },
      { id: 'performance', label: 'Performance' },
      { id: 'ratings', label: 'Ratings' },
      { id: 'activity', label: 'Activity' }
    );
    if (isAdmin || isCreativeHead) {
      availableTabs.push({ id: 'changes', label: 'Changes Log' });
    }
  } else if (isSmOrCreativeRole) {
    // Phase 8: an SM manager or Creative Manager who owns production steps gets the worker tabs
    // too, and a Creative Manager's own review work is on the Reviews tab (when visible).
    if (kpiData?.worker) availableTabs.push({ id: 'work', label: 'Work' }, { id: 'performance', label: 'Performance' });
    if (kpiData?.creativeHead) availableTabs.push({ id: 'reviews', label: 'Reviews' });
    availableTabs.push({ id: 'activity', label: 'Activity' });
  }

  // Handle Operational Edit Save
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/team/${targetId}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setShowEditModal(false);
      fetchBaseProfile();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update details');
    }
  };

  // Open Edit Profile Modal
  const openEditProfileModal = () => {
    if (!profile) return;
    const phoneVal = profile.phone || '';
    const waVal = profile.whatsappNumber || '';
    setProfileForm({
      name: profile.name || '',
      preferredName: profile.preferredName || '',
      email: profile.email || '',
      phone: phoneVal,
      whatsappNumber: waVal,
      sameAsPhone: Boolean(phoneVal && waVal === phoneVal),
      about: profile.about || '',
      languages: Array.isArray(profile.languages) ? [...profile.languages] : [],
      skills: Array.isArray(profile.skills) ? [...profile.skills] : [],
    });
    setInitialPhone(phoneVal);
    setIsPhoneVerified(Boolean(phoneVal && (profile.phoneVerified || profile.phoneVerifiedAt)));
    setPhoneVerificationToken(null);
    setOtpSent(false);
    setOtpCode('');
    setOtpError(null);
    setOtpSuccess(null);
    setProfileError(null);
    setProfileSuccess(null);
    setShowEditProfileModal(true);
  };

  // Phone number change handling
  const handlePhoneChange = (val: string) => {
    const clean = val.replace(/[\s\-\(\)]/g, '');
    const cleanInitial = initialPhone.replace(/[\s\-\(\)]/g, '');
    setProfileForm((prev) => ({
      ...prev,
      phone: val,
      whatsappNumber: prev.sameAsPhone ? val : prev.whatsappNumber,
    }));
    setOtpError(null);
    setOtpSuccess(null);
    if (clean === cleanInitial && profile?.phoneVerified) {
      setIsPhoneVerified(true);
      setOtpSent(false);
    } else {
      setIsPhoneVerified(false);
      setPhoneVerificationToken(null);
    }
  };

  // Send OTP for mobile verification
  const handleSendPhoneOtp = async () => {
    const clean = profileForm.phone.replace(/[\s\-\(\)]/g, '');
    if (!clean || !/^\+?[1-9]\d{6,14}$/.test(clean)) {
      setOtpError('Please enter a valid mobile number (e.g. +919876543210).');
      return;
    }
    setOtpSending(true);
    setOtpError(null);
    setOtpSuccess(null);
    try {
      const res = await apiFetch<{
        success: boolean;
        message: string;
        sentTo?: string;
        resendAfterSeconds?: number;
        testOtp?: string;
      }>(
        '/api/me/phone-otp/send',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: clean }),
        }
      );
      // The code goes to the registered email ("We sent a 6-digit code to m•••@…").
      setOtpSent(true);
      setOtpCode('');
      setOtpSentTo(res.sentTo || null);
      setOtpCountdown(res.resendAfterSeconds ?? 60);
    } catch (err: any) {
      const wait = Number(err?.details?.retryAfterSeconds);
      if (wait > 0) setOtpCountdown(wait);
      setOtpError(err?.message || "We couldn't send the email. Try again.");
    } finally {
      setOtpSending(false);
    }
  };

  // Verify mobile OTP
  const handleVerifyPhoneOtp = async () => {
    const clean = profileForm.phone.replace(/[\s\-\(\)]/g, '');
    if (!otpCode || otpCode.trim().length !== 6) {
      setOtpError('Please enter the 6-digit verification code.');
      return;
    }
    setOtpVerifying(true);
    setOtpError(null);
    setOtpSuccess(null);
    try {
      const res = await apiFetch<{
        success: boolean;
        verified: boolean;
        verificationToken: string;
        message: string;
      }>('/api/me/phone-otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: clean, otp: otpCode.trim() }),
      });
      if (res.verified && res.verificationToken) {
        setIsPhoneVerified(true);
        setPhoneVerificationToken(res.verificationToken);
        setOtpSuccess('Mobile phone verified successfully!');
        setOtpSent(false);
      }
    } catch (err: any) {
      setOtpError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setOtpVerifying(false);
    }
  };

  // Add / Remove Languages
  const addLanguage = () => {
    const val = languageInput.trim();
    if (!val) return;
    if (profileForm.languages.length >= 5) {
      setProfileError('Maximum 5 languages permitted.');
      return;
    }
    if (!profileForm.languages.includes(val)) {
      setProfileForm((prev) => ({ ...prev, languages: [...prev.languages, val] }));
    }
    setLanguageInput('');
  };

  const removeLanguage = (lang: string) => {
    setProfileForm((prev) => ({
      ...prev,
      languages: prev.languages.filter((l) => l !== lang),
    }));
  };

  // Add / Remove Skills
  const addSkill = () => {
    const val = skillInput.trim();
    if (!val) return;
    if (profileForm.skills.length >= 10) {
      setProfileError('Maximum 10 skill tags permitted.');
      return;
    }
    if (val.length > 30) {
      setProfileError('Skill tag must not exceed 30 characters.');
      return;
    }
    if (!profileForm.skills.includes(val)) {
      setProfileForm((prev) => ({ ...prev, skills: [...prev.skills, val] }));
    }
    setSkillInput('');
  };

  const removeSkill = (skill: string) => {
    setProfileForm((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skill),
    }));
  };

  // Save Profile Changes
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    if (!profileForm.name || profileForm.name.trim().length < 2) {
      setProfileError('Full legal name must be at least 2 characters.');
      return;
    }

    const cleanPhone = profileForm.phone.replace(/[\s\-\(\)]/g, '');
    const cleanInitial = initialPhone.replace(/[\s\-\(\)]/g, '');
    const cleanWhatsapp = profileForm.whatsappNumber.replace(/[\s\-\(\).]/g, '');

    // Mobile verification enforcement (only while PHONE_VERIFICATION_REQUIRED is on)
    if (PHONE_VERIFICATION_REQUIRED && cleanPhone && cleanPhone !== cleanInitial && !isPhoneVerified) {
      setProfileError('Mobile phone number must be verified with OTP before saving.');
      return;
    }

    setSavingProfile(true);

    try {
      if (isSelf) {
        const payload: any = {
          name: profileForm.name.trim(),
          preferredName: profileForm.preferredName.trim(),
          // Cleaned like the mobile number: "+91 90721 90088" is saved as "+919072190088".
          whatsappNumber: cleanWhatsapp,
          about: profileForm.about.trim(),
          languages: profileForm.languages,
          skills: profileForm.skills,
        };

        if (cleanPhone !== cleanInitial) {
          payload.phone = cleanPhone;
          if (phoneVerificationToken) {
            payload.phoneVerificationToken = phoneVerificationToken;
          }
        }

        await apiFetch<{ success: boolean; data: any }>('/api/me/profile', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        setProfileSuccess('Profile updated successfully!');
        await fetchBaseProfile();
        closeEditTimer.current = setTimeout(() => setShowEditProfileModal(false), 500);
      } else if (isAdmin) {
        const payload: any = {
          name: profileForm.name.trim(),
          preferredName: profileForm.preferredName.trim(),
          email: profileForm.email.trim(),
          phone: cleanPhone,
          whatsappNumber: cleanWhatsapp,
          about: profileForm.about.trim(),
          languages: profileForm.languages,
          skills: profileForm.skills,
          reason: 'Admin profile update',
        };

        await apiFetch<{ success: boolean; data: any }>(`/api/team/${targetId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        setProfileSuccess('Profile updated successfully!');
        await fetchBaseProfile();
        closeEditTimer.current = setTimeout(() => setShowEditProfileModal(false), 500);
      }
    } catch (err: any) {
      // A validation error names the field ("WhatsApp number must be a valid format …"), not just
      // "Invalid input parameters or request body".
      const fieldMessage = Array.isArray(err?.details) ? err.details.find((d: any) => d?.message)?.message : undefined;
      setProfileError(fieldMessage || err?.message || 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  // Handle Reassign
  const handleReassign = async () => {
    if (!targetAssigneeId) {
      toast.error('Please select a target assignee');
      return;
    }
    // Steps on approved plan posts move only by edit requests the approver decides: a reason.
    const reason = await promptDialog({
      title: 'Reason for moving these steps',
      label: 'Steps on approved posts go to the approver as edit requests (started steps stay). Reason (the approver reads it):',
      confirmLabel: 'Continue',
      required: true,
      validate: (v) => (v.trim().length < 10 ? 'Give a reason of at least 10 characters.' : null),
    });
    if (reason === null) return;
    try {
      setReassigning(true);
      const res = await apiFetch<{ data: { reassignedCount: number; editRequested?: boolean; editRequests?: unknown[]; keptStarted?: unknown[]; failedRequests?: { message: string }[] } }>(`/api/team/${targetId}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ targetPersonId: targetAssigneeId, reason: reason.trim() }),
      });
      setShowReassignModal(false);
      // One message per outcome.
      const d = res?.data;
      const moved = d?.reassignedCount ?? 0;
      if (moved) toast.success(`${moved} ${moved === 1 ? 'step' : 'steps'} moved now.`);
      if (d?.editRequested) toast.info(`${REQUEST_SENT_TEXT}: ${d.editRequests?.length || 1} approved ${(d.editRequests?.length || 1) === 1 ? 'post' : 'posts'}. Their steps move when approved.`);
      if (d?.keptStarted?.length) toast.info(`${d.keptStarted.length} started ${d.keptStarted.length === 1 ? 'step stays' : 'steps stay'} with the current owner.`);
      if (d?.failedRequests?.length) toast.error(`${d.failedRequests.length} request(s) could not be sent: ${d.failedRequests[0].message}`);
      if (!moved && !d?.editRequested && !d?.keptStarted?.length && !d?.failedRequests?.length) toast.info('Nothing to move.');
      fetchBaseProfile();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to reassign steps');
    } finally {
      setReassigning(false);
    }
  };

  // Status toggle
  const handleToggleStatus = async () => {
    // Invited people are suspended (invitation withdrawn), never made active here.
    const suspending = profile.status !== 'suspended';
    const reason = await promptDialog({
      title: suspending ? `Suspend ${profile.name || 'this person'}?` : `Reactivate ${profile.name || 'this person'}?`,
      label: suspending
        ? 'They are signed out and cannot sign in until reactivated. Reason (kept in the access History):'
        : 'They can sign in again. Reason (kept in the access History):',
      confirmLabel: suspending ? 'Suspend' : 'Reactivate',
      required: true,
      validate: (v) => (v.trim().length < 3 ? 'Give a reason of at least 3 characters.' : null),
    });
    if (reason === null) return;
    try {
      await apiFetch(`/api/team/${targetId}/status`, { method: 'POST', body: JSON.stringify({ reason }) });
      fetchBaseProfile();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to toggle status');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-16 space-y-6 animate-fade-in">
      {/* Back to Directory Link (leadership only) */}
      {!isProfileRoute && (
        <button
          type="button"
          onClick={() => navigate('/team')}
          className="inline-flex items-center gap-1.5 min-h-[44px] -my-3 text-[13px] font-semibold text-ui-muted hover:text-ui-ink transition-colors rounded-full"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Team Directory
        </button>
      )}

      {/* Transparency Notice for Worker Self-View */}
      {isSelf && isWorkerRole && (
        <div className="p-4 rounded-ui-card bg-white/60 text-[13px] text-ui-text flex items-start gap-2.5">
          <Info className="w-4 h-4 text-ui-ink shrink-0 mt-0.5" />
          <p className="font-medium">
            Your work history, timings and ratings are visible to the Admin, Marketing Head, Production Head, Creative Manager, Marketing Growth Manager
            and SM Manager.
          </p>
        </div>
      )}

      {/* Profile Header Glass Card */}
      <div className="glass-panel rounded-ui-panel p-5 sm:p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4">
            {isSelf || isAdmin ? (
              <button
                type="button"
                onClick={() => setIsCropModalOpen(true)}
                title="Click to change profile photo"
                aria-label="Change profile photo"
                className="relative group shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ui-ink focus-visible:ring-offset-2"
              >
                <Avatar url={profile.avatarUrl} name={profile.name} size="lg" />
                <span className="absolute inset-0 rounded-full ui-scrim flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                  <Camera className="w-5 h-5 text-white" aria-hidden="true" />
                  <span className="text-[10px] font-semibold text-white mt-0.5">Edit</span>
                </span>
              </button>
            ) : (
              <div className="relative shrink-0">
                <Avatar url={profile.avatarUrl} name={profile.name} size="lg" />
              </div>
            )}
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-[24px] sm:text-[28px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink">
                  {displayName}
                </h1>
                <span
                  className={`status-chip text-[11px] font-semibold px-2 py-0.5 ${
                    profile.status === 'active' ? 'status-approved' : 'status-not-started'
                  }`}
                >
                  {profile.status}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className={`role-badge ${roleClass(profile.role)} font-extrabold px-2 py-0.5`}>
                  {roleLabel}
                </span>
                {profile.jobRole && (
                  <span className="font-semibold text-ui-text bg-white/70 px-2 py-0.5 rounded-full">
                    {profile.jobRole}
                  </span>
                )}
                {profile.department?.name && (
                  <span className="font-semibold text-ui-muted">
                    {profile.department.name}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ui-muted font-medium pt-1">
                <span>
                  Member since{' '}
                  {profile.createdAt
                    ? new Date(profile.createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        year: 'numeric',
                      })
                    : '—'}
                </span>
                <span>•</span>
                <span>
                  Last sign-in:{' '}
                  {profile.lastLoginAt
                    ? new Date(profile.lastLoginAt).toLocaleDateString()
                    : 'Never'}
                </span>
                <span>•</span>
                <span className="font-semibold text-ui-text">
                  Limit: {profile.activeStepLimit || 4} steps due a week
                </span>
              </div>
            </div>
          </div>

          {/* Action Buttons for Elevated Roles & Profile Editing */}
          {!isExecutive && (
            <div className="flex items-center gap-2 flex-wrap self-start lg:self-center">
              {(isSelf || isAdmin) && (
                <button
                  type="button"
                  onClick={openEditProfileModal}
                  className="ui-btn ui-btn-primary h-11"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </button>
              )}

              {(isAdmin || isCreativeHead || isSmManager) && !isSelf && (
                <button
                  type="button"
                  onClick={() => setShowReassignModal(true)}
                  className="ui-btn ui-btn-secondary h-11"
                >
                  Reassign Steps
                </button>
              )}

              {(isAdmin || isCreativeHead) && !isSelf && (
                <button
                  type="button"
                  onClick={() => setShowEditModal(true)}
                  className="ui-btn ui-btn-secondary h-11"
                >
                  Edit Operational Details
                </button>
              )}

              {isAdmin && !isSelf && (
                <button
                  type="button"
                  onClick={handleToggleStatus}
                  className="ui-btn ui-btn-secondary h-11"
                >
                  {/* Invited people are suspended (invitation withdrawn), never made active here. */}
                  {profile.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                </button>
              )}

              {/* Admin-only account controls; never shown on the admin's own profile. */}
              {isAdmin && !isSelf && (
                <AdminAccountActions
                  person={{ _id: targetId as string, name: profile.name, role: profile.role }}
                  onDone={(message, action) => {
                    setAccountNotice(message);
                    if (action === 'role') fetchBaseProfile();
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Always mounted so screen readers announce the result; takes no space when empty. */}
        <div role="status" aria-live="polite" className="!mt-0">
          {accountNotice && (
            <p className="mt-6 status-tint status-approved rounded-ui-card px-4 py-3 text-[13px] font-medium">
              {accountNotice}
            </p>
          )}
        </div>

          {/* Contact Details (Hidden for Executive) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-ui-line text-xs">
            {profile.email ? (
              <div className="flex items-center gap-2 text-ui-text truncate">
                <Mail className="w-3.5 h-3.5 text-ui-muted shrink-0" />
                <span className="truncate">{profile.email}</span>
                <span
                  className="text-[11px] font-semibold text-ui-text bg-white/70 px-1.5 py-0.5 rounded-full flex items-center gap-1 shrink-0"
                  title="Official registered email (Admin managed)"
                >
                  <Lock className="w-2.5 h-2.5 text-ui-muted" /> Official
                </span>
              </div>
            ) : isExecutive ? (
              <span className="text-ui-muted italic">Contact details restricted</span>
            ) : null}

            {profile.phone && (
              <div className="flex items-center gap-2 text-ui-text truncate">
                <Phone className="w-3.5 h-3.5 text-ui-muted shrink-0" />
                <span>{profile.phone}</span>
                {(profile.phoneVerified || profile.phoneVerifiedAt) && (
                  <span className="status-chip status-approved text-[11px] font-semibold px-1.5 py-0.5 shrink-0">
                    <CheckCircle2 className="w-3 h-3" /> Verified
                  </span>
                )}
              </div>
            )}

            {profile.whatsappNumber && (
              <a
                href={`https://wa.me/${profile.whatsappNumber.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[44px] -my-3 text-ui-ink font-semibold hover:underline underline-offset-4"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                WhatsApp Message
              </a>
            )}
          </div>

        {/* Skills and Work Preferences Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-ui-line text-xs">
          <span className="text-ui-muted font-medium text-xs">
            Work Preferences:
          </span>
          {profile.workPreferences?.length > 0 ? (
            profile.workPreferences.map((pref: string) => (
              <span
                key={pref}
                className="px-2 py-0.5 rounded-full bg-white/70 text-ui-text font-semibold text-[11px]"
              >
                {pref}
              </span>
            ))
          ) : (
            <span className="text-ui-muted italic">None specified</span>
          )}

          {profile.skills?.length > 0 && (
            <>
              <span className="text-ui-muted ml-2" aria-hidden="true">|</span>
              <span className="text-ui-muted font-medium text-xs ml-2">
                Skills:
              </span>
              {profile.skills.map((skill: string) => (
                <span
                  key={skill}
                  className="px-2 py-0.5 rounded-full bg-white/70 text-ui-text font-medium text-[11px]"
                >
                  {skill}
                </span>
              ))}
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="glass-card overflow-hidden">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-ui-line">
        {/* Load & Band */}
        <div className="p-4 sm:p-5 bg-ui-card space-y-1">
          <span className="text-[13px] font-medium text-ui-muted block">
            Workload
          </span>
          <div className="flex flex-wrap items-center gap-1.5" data-testid="profile-workload">
            <span className="text-sm font-semibold text-ui-ink">
              {profile.kpis?.workload ? countsText(profile.kpis.workload) : '—'}
            </span>
            <BandChip band={profile.kpis?.workload?.band} />
          </div>
        </div>

        {/* In Progress */}
        <div className="p-4 sm:p-5 bg-ui-card space-y-1">
          <span className="text-[13px] font-medium text-ui-muted block">
            In Progress
          </span>
          <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
            {profile.kpis?.inProgressCount || 0}
          </span>
        </div>

        {/* Waiting for Approval */}
        <div className="p-4 sm:p-5 bg-ui-card space-y-1">
          <span className="text-[13px] font-medium text-ui-muted block">
            Waiting Approval
          </span>
          <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
            {profile.kpis?.waitingApprovalCount || 0}
          </span>
        </div>

        {/* Late */}
        <div className="p-4 sm:p-5 bg-ui-card space-y-1">
          <span className="text-[13px] font-medium text-ui-muted block">
            Overdue
          </span>
          <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums" data-testid="profile-overdue-count">
            {profile.kpis?.lateCount || 0}
          </span>
        </div>

        {/* On-Time Rate */}
        <div className="p-4 sm:p-5 bg-ui-card space-y-1">
          <span className="text-[13px] font-medium text-ui-muted block">
            On-Time Rate
          </span>
          <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums" data-testid="profile-on-time">
            {profile.kpis?.onTimeRate === null || profile.kpis?.onTimeRate === undefined ? 'No data' : `${profile.kpis.onTimeRate}%`}
          </span>
          {!!profile.kpis?.delayedByEarlier && (
            <span className="text-[11px] text-ui-muted block" data-testid="profile-delayed">
              {profile.kpis.delayedText}
            </span>
          )}
        </div>

        {/* Average Rating (Shown only if >= 3 ratings) */}
        <div className="p-4 sm:p-5 bg-ui-card space-y-1">
          <span className="text-[13px] font-medium text-ui-muted block">
            Avg Rating
          </span>
          {profile.kpis?.averageRating !== null && profile.kpis?.averageRating !== undefined ? (
            <div className="flex items-center gap-1 text-ui-ink">
              <Star className="w-4 h-4 fill-current" aria-hidden="true" />
              <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
                {profile.kpis.averageRating}
              </span>
              <span className="text-xs text-ui-muted">
                ({profile.kpis.ratingCount})
              </span>
            </div>
          ) : (
            <span className="text-xs text-ui-muted italic block mt-1">
              &lt; 3 ratings
            </span>
          )}
        </div>
      </div>
      </div>

      {/* Tabs Navigation and Global Date Range Control */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto no-scrollbar">
        <div className="ui-tabs">
          {availableTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
              className={`ui-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        </div>

        {/* Global Date Range selector (for Work, Performance, Ratings, Activity) */}
        {activeTab !== 'overview' && activeTab !== 'changes' && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="profile-range" className="text-[13px] text-ui-muted font-medium">Range:</label>
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              id="profile-range"
              className="ui-select"
            >
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Phase 8: KPI cards for the chosen period; the person's own figures only */}
          <section className="glass-panel rounded-ui-panel p-5 space-y-4" data-testid="profile-kpis">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-ui-ink">Work figures</h3>
                <p className="text-xs text-ui-muted mt-1">
                  {kpiData ? `${kpiData.period.label}. ` : ''}Steps count by their due date (IST). For coaching only; nothing is compared with anyone else.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <PeriodPicker value={kpiChoice} onChange={setKpiChoice} />
                {kpiData?.canDownload && (
                  <DownloadReport targetId={targetId as string} choice={kpiChoice} personName={profile.name} />
                )}
              </div>
            </div>
            {kpiData?.worker ? (
              <WorkerCards worker={kpiData.worker} />
            ) : (
              <p className="text-xs text-ui-muted">{kpiData ? 'No production steps assigned.' : 'Loading figures…'}</p>
            )}
          </section>

          {/* Phase 7: open overdue and blocked steps, by the shared labels */}
          {overviewData?.timeSummary && (
            <div className="grid grid-cols-2 gap-3" data-testid="profile-time-summary">
              <div className="glass-card p-4">
                <span className="text-[13px] font-medium text-ui-muted block">Open overdue</span>
                <span className="text-2xl font-black text-ui-ink tabular-nums" data-testid="profile-open-overdue">{overviewData.timeSummary.openOverdue}</span>
              </div>
              <div className="glass-card p-4">
                <span className="text-[13px] font-medium text-ui-muted block">Blocked</span>
                <span className="text-2xl font-black text-ui-ink tabular-nums" data-testid="profile-blocked">{overviewData.timeSummary.blocked}</span>
              </div>
            </div>
          )}
          {/* Operational summary for leadership roles */}
          {overviewData?.operationalSummary && (
            <div className="p-4 rounded-2xl bg-white/70 border border-ui-line space-y-2">
              <h3 className="text-xs font-black text-ui-ink">
                Leadership Operational Summary
              </h3>
              {roleAccess(overviewData.operationalSummary.role).can('review.decide') && (
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-ui-ink font-semibold block">Pending Reviews Queue:</span>
                    <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
                      {overviewData.operationalSummary.pendingReviewsCount}
                    </span>
                  </div>
                  <div>
                    <span className="text-ui-ink font-semibold block">Approved Past 30 Days:</span>
                    <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
                      {overviewData.operationalSummary.approvedPast30Days}
                    </span>
                  </div>
                </div>
              )}
              {roleAccess(overviewData.operationalSummary.role).can('calendar.plan') && (
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-ui-ink font-semibold block">Active Calendar Plans:</span>
                    <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
                      {overviewData.operationalSummary.activePlansCount}
                    </span>
                  </div>
                  <div>
                    <span className="text-ui-ink font-semibold block">Upcoming Postings:</span>
                    <span className="text-[24px] leading-8 font-semibold text-ui-ink tabular-nums">
                      {overviewData.operationalSummary.upcomingPostingsCount}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Right Now */}
            <div className="glass-panel rounded-ui-panel p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-ui-muted">
                  Right Now ({overviewData?.rightNow?.length || 0})
                </h3>
              </div>
              <div className="space-y-3">
                {overviewData?.rightNow?.length > 0 ? (
                  overviewData.rightNow.map((item: any) => (
                    <div
                      key={item._id}
                      className="p-3 rounded-xl bg-white/60 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-white/70 text-ui-ink">
                          {item.stageKey}
                        </span>
                        <span className={`status-chip ${statusClass(statusTone(displayStatus(item)))} text-[10px] font-bold px-2 py-0.5`}>
                          {getStepStatusLabel(displayStatus(item))}
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-slate-900 line-clamp-1">{item.title}</h4>
                      <div className="flex items-center justify-between text-[11px] text-ui-muted">
                        <span>Due: {dueDayText(item.deadline)}</span>
                        <span className="font-semibold text-slate-700">
                          {item.status === 'In Progress' && item.measures?.workTimeFormatted !== '—'
                            ? `Working for ${item.measures.workTimeFormatted}`
                            : displayStatus(item) === 'Pending'
                            ? `Waiting for approval (${item.measures?.approvalWaitFormatted || '—'})`
                            : item.status === 'Feedback'
                            ? 'Changes requested'
                            : '—'}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-ui-muted italic">No steps currently active</p>
                )}
              </div>
            </div>

            {/* 8-Week Load History Trend Chart */}
            <div className="glass-panel rounded-ui-panel p-5 space-y-4">
              <h3 className="text-xs font-black text-ui-muted">
                Steps due per week (last 8 weeks)
              </h3>
              <div className="h-56 w-full">
                {overviewData?.loadTrend ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overviewData.loadTrend}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--ui-line)" />
                      <XAxis dataKey="weekLabel" tick={{ fontSize: 11, fill: 'var(--ui-muted)' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--ui-muted)' }} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fill: 'rgb(var(--ui-ink-rgb) / 0.04)' }} contentStyle={{ borderRadius: 16, border: '1px solid var(--ui-line)', fontSize: 12 }} />
                      <Bar dataKey="stepsDue" fill="var(--ui-blue)" radius={[6, 6, 0, 0]} name="Steps due">
                        <LabelList dataKey="stepsDue" position="top" style={{ fontSize: 11, fill: 'var(--ui-text)' }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-ui-muted">
                    Loading trend...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Next Up Queue */}
          <div className="glass-panel rounded-ui-panel p-5 space-y-3">
            <h3 className="text-xs font-black text-ui-muted">
              Next Up ({overviewData?.nextUp?.length || 0})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {overviewData?.nextUp?.length > 0 ? (
                overviewData.nextUp.map((item: any) => (
                  <div key={item._id} className="p-3 rounded-xl bg-white/60 space-y-1">
                    <span className="text-[10px] font-black px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                      {item.stageKey}
                    </span>
                    <h4 className="text-xs font-bold text-slate-900 line-clamp-1">{item.title}</h4>
                    <p className="text-[11px] text-ui-muted">
                      Due: {dueDayText(item.deadline)}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-ui-muted italic">No upcoming queued deliverables</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WORK */}
      {activeTab === 'work' && (
        <div className="space-y-4">
          <div className="glass-card p-4 space-y-3">
            <h3 className="text-xs font-black text-ui-muted">
              Assigned Deliverables ({workData?.pagination?.total || 0})
            </h3>
            <div className="space-y-3">
              {workData?.items?.map((item: any) => {
                const isExpanded = expandedWorkItemId === item._id;
                return (
                  <div
                    key={item._id}
                    className="p-4 rounded-xl bg-white/60 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-white/70 text-ui-ink">
                            {item.stageKey}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                            {item.status}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white/70 text-ui-ink">
                            Calendar: {item.calendar}
                          </span>
                          <TimeLabelChips labels={item.timeLabels} />
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 mt-1">{item.title}</h4>
                        <DelayReasonNote reason={item.delayReason} className="mt-2" />
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedWorkItemId(isExpanded ? null : item._id)}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 text-xs font-bold inline-flex items-center gap-1"
                      >
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        Timeline
                      </button>
                    </div>

                    {/* Compact Metrics Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-ui-line">
                      <div>
                        <span className="text-ui-muted block text-[10px] font-bold">Due Date</span>
                        <span className="font-semibold text-slate-800">
                          {dueDayText(item.deadline)}
                        </span>
                      </div>
                      <div>
                        <span className="text-ui-muted block text-[10px] font-bold">Net Work Time</span>
                        <span className="font-semibold text-slate-800">
                          {item.measures?.workTimeFormatted || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-ui-muted block text-[10px] font-bold">Approval Wait</span>
                        <span className="font-semibold text-slate-800">
                          {item.measures?.approvalWaitFormatted || '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-ui-muted block text-[10px] font-bold">Revisions</span>
                        <span className="font-semibold text-slate-800">{item.revisions || 0}</span>
                      </div>
                    </div>

                    {/* Expanded Timeline Breakdown */}
                    {isExpanded && (
                      <div className="p-3 rounded-xl bg-white/60 text-xs space-y-2">
                        <h5 className="font-bold text-slate-800">Step Timeline & Revision Rounds</h5>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600">
                          <div>Assigned: {item.assignedAt ? new Date(item.assignedAt).toLocaleString() : '—'}</div>
                          <div>Unlocked: {item.unlockedAt ? new Date(item.unlockedAt).toLocaleString() : '—'}</div>
                          <div>Started: {item.startedAt ? new Date(item.startedAt).toLocaleString() : '—'}</div>
                          <div>Submitted: {item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '—'}</div>
                          <div>Decided: {item.decisionAt ? new Date(item.decisionAt).toLocaleString() : '—'}</div>
                          <div>Approved: {item.approvedAt ? new Date(item.approvedAt).toLocaleString() : '—'}</div>
                        </div>

                        {item.intervals?.length > 0 && (
                          <div className="pt-2">
                            <span className="font-semibold text-xs text-ui-ink block">Paused intervals:</span>
                            {item.intervals.map((iv: any, idx: number) => (
                              <div key={idx} className="text-[10px] text-ui-muted">
                                • {(INTERVAL_KIND_LABELS as Record<string, string>)[iv.kind] || iv.kind}: {(PAUSE_REASON_LABELS as Record<string, string>)[iv.reason] || iv.reason || 'No reason'} ({formatDuration(new Date(iv.endedAt || Date.now()).getTime() - new Date(iv.startedAt).getTime())})
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PERFORMANCE */}
      {activeTab === 'performance' && (
        <div className="space-y-6">
          {/* Phase 8: charts for the chosen period (period picker on the Overview tab) */}
          {kpiData?.worker && (
            <section className="space-y-3" data-testid="profile-charts">
              <p className="text-xs text-ui-muted">{kpiData.period.label}. The monthly trend counts steps by their finish date.</p>
              <WorkerCharts worker={kpiData.worker} />
            </section>
          )}
          {/* Craft Metrics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-card p-4 space-y-1" data-testid="performance-on-time">
              <span className="text-[10px] font-black text-ui-muted block">On-Time Rate</span>
              <span className="text-2xl font-black text-ui-ink">
                {performanceData?.current?.onTimeRate === null || performanceData?.current?.onTimeRate === undefined
                  ? 'No data'
                  : `${performanceData.current.onTimeRate}%`}
              </span>
              <span className="text-[11px] text-ui-muted block">
                {performanceData?.current?.onTimeTotal
                  ? `${performanceData.current.onTimeCount} of ${performanceData.current.onTimeTotal} steps by their due date (IST)`
                  : 'First submissions by the due date (IST)'}
              </span>
              {!!performanceData?.current?.delayedByEarlier && (
                <span className="text-[11px] text-ui-muted block" data-testid="performance-delayed">
                  {performanceData.current.delayedText}
                </span>
              )}
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[10px] font-black text-ui-muted block">
                First-Pass Approval Rate
              </span>
              <span className="text-2xl font-black text-ui-ink">
                {performanceData?.current?.firstPassApprovalRate === null || performanceData?.current?.firstPassApprovalRate === undefined
                  ? 'No data'
                  : `${performanceData.current.firstPassApprovalRate}%`}
              </span>
              <span className="text-[11px] text-ui-muted block">
                Approved in Round 1
              </span>
            </div>

            <div className="glass-card p-4 space-y-1">
              <span className="text-[10px] font-black text-ui-muted block">
                Avg Work Time
              </span>
              <span className="text-2xl font-black text-slate-900">
                {performanceData?.current?.avgWorkTimeFormatted || '—'}
              </span>
              <span className="text-[11px] text-ui-muted block">
                Net creative craftsmanship
              </span>
            </div>

            <div className="glass-card p-4 space-y-1">
              <span className="text-[10px] font-black text-ui-muted block">
                Avg Waiting to Start
              </span>
              <span className="text-2xl font-black text-slate-900">
                {performanceData?.current?.avgWaitingToStartFormatted || '—'}
              </span>
              <span className="text-[11px] text-ui-muted block">
                Unlocked to started
              </span>
            </div>

            <div className="glass-card p-4 space-y-1">
              <span className="text-[10px] font-black text-ui-muted block">
                Avg Approval Wait
              </span>
              <span className="text-2xl font-black text-slate-900">
                {performanceData?.current?.avgApprovalWaitFormatted || '—'}
              </span>
              <span className="text-[11px] text-ui-muted block">
                Submitted to review decision
              </span>
            </div>
          </div>

          {/* Monthly Output Trend Chart */}
          <div className="glass-panel rounded-ui-panel p-5 space-y-4">
            <h3 className="text-xs font-black text-ui-muted">
              Trailing 6-Month Deliverables Output Trend
            </h3>
            <div className="h-64 w-full">
              {performanceData?.monthlyOutputTrend ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={performanceData.monthlyOutputTrend}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--ui-line)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--ui-muted)' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--ui-muted)' }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: 'rgb(var(--ui-ink-rgb) / 0.04)' }} contentStyle={{ borderRadius: 16, border: '1px solid var(--ui-line)', fontSize: 12 }} />
                    <Bar dataKey="count" fill="var(--ui-blue)" radius={[6, 6, 0, 0]} name="Completed Pieces">
                      <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: 'var(--ui-text)' }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-ui-muted">
                  Loading monthly trend...
                </div>
              )}
            </div>
          </div>

          {/* Anti-Ranking Notice */}
          <div className="p-3.5 rounded-xl bg-white/60 text-xs text-ui-muted flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-ui-muted shrink-0" />
            <span>
              HACA Marketing OS enforces individual craftsmanship metrics. Cross-person rankings,
              speed scorecards, and peer comparisons are strictly prohibited.
            </span>
          </div>
        </div>
      )}

      {/* Phase 8: Creative Manager review work (admin, executive, and the Creative Manager on their own profile) */}
      {activeTab === 'reviews' && kpiData?.creativeHead && (
        <div className="space-y-6" data-testid="profile-reviews">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <p className="text-xs text-ui-muted">{kpiData.period.label}. Reviews count by decision date (IST).</p>
            <PeriodPicker value={kpiChoice} onChange={setKpiChoice} />
          </div>
          <ReviewerCards ch={kpiData.creativeHead} />
          <ReviewerCharts ch={kpiData.creativeHead} />
        </div>
      )}

      {/* TAB 4: RATINGS */}
      {activeTab === 'ratings' && (
        <div className="glass-panel rounded-ui-panel p-5 space-y-4">
          <h3 className="text-xs font-black text-ui-muted">
            Ratings & Feedback Summary
          </h3>
          {ratingsData?.averageRating !== null && ratingsData?.averageRating !== undefined ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="text-3xl font-black text-slate-900">
                  {ratingsData.averageRating}
                </span>
                <div>
                  <div className="flex items-center text-amber-500">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-4 h-4 ${
                          s <= Math.round(ratingsData.averageRating)
                            ? 'fill-current'
                            : 'text-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs text-ui-muted font-semibold">
                    Based on {ratingsData.totalRatings || 0} reviews
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-ui-muted italic">
              Fewer than 3 ratings received. Average rating is kept confidential until minimum 3
              reviews are recorded.
            </p>
          )}
        </div>
      )}

      {/* TAB 5: ACTIVITY */}
      {activeTab === 'activity' && (
        <div className="glass-panel rounded-ui-panel p-5 space-y-4">
          <h3 className="text-xs font-black text-ui-muted">
            Recent Operational Activity
          </h3>
          <div className="space-y-3">
            {activityData?.length > 0 ? (
              activityData.map((ev: any) => (
                <div key={ev._id} className="p-3 rounded-xl bg-white/60 text-xs flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-800">{ev.action}</span>
                    <p className="text-[11px] text-ui-muted">
                      Entity: {ev.entityType} • Actor: {ev.actorId?.name || 'System'}
                    </p>
                  </div>
                  <span className="text-[10px] text-ui-muted">
                    {new Date(ev.timestamp || ev.createdAt).toLocaleString()}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-ui-muted italic">No activity recorded</p>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: CHANGES AUDIT LOG */}
      {activeTab === 'changes' && (isAdmin || isCreativeHead) && (
        <div className="glass-panel rounded-ui-panel p-5 space-y-4">
          <h3 className="text-xs font-black text-ui-muted">
            Operational Changes Audit Log
          </h3>
          <div className="overflow-x-auto">
            <table className="ui-table w-full text-left text-xs">
              <thead className="bg-slate-50 text-ui-muted font-bold text-[10px]">
                <tr>
                  <th className="p-2.5">Date & Time</th>
                  <th className="p-2.5">Changed By</th>
                  <th className="p-2.5">Field</th>
                  <th className="p-2.5">Old Value</th>
                  <th className="p-2.5">New Value</th>
                  <th className="p-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {changesData?.map((log: any) => (
                  <tr key={log._id}>
                    <td className="p-2.5 text-ui-muted whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="p-2.5 font-bold text-slate-800">
                      {log.actorId?.name || 'Admin'}
                    </td>
                    <td className="p-2.5 font-semibold text-ui-ink">{log.field}</td>
                    <td className="p-2.5 text-ui-muted">
                      {JSON.stringify(log.oldValue || '—')}
                    </td>
                    <td className="p-2.5 font-bold text-slate-900">
                      {JSON.stringify(log.newValue || '—')}
                    </td>
                    <td className="p-2.5 text-ui-muted italic">{log.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: Reassign Steps */}
      {showReassignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 ui-scrim backdrop-blur-xs">
          <div
            ref={reassignDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-reassign-title"
            className="glass-modal w-full max-w-md p-6 space-y-4"
          >
            <h3 id="profile-reassign-title" className="text-base font-bold text-ui-ink">Reassign Steps</h3>
            <p className="text-xs text-ui-muted">
              Reassign active deliverable steps from {profile.name} to another team member.
            </p>
            <div className="space-y-2">
              <label className="text-[13px] font-medium text-ui-muted block">New Assignee</label>
              <select
                value={targetAssigneeId}
                onChange={(e) => setTargetAssigneeId(e.target.value)}
                className="ui-select w-full"
              >
                <option value="">Select team member...</option>
                {allWorkers.map((w) => (
                  <option key={w._id} value={w._id}>
                    {ownerOptionLabel(w.preferredName ? `${w.preferredName} (${w.name})` : w.name, teamWorkload.get(String(w._id)))}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReassignModal(false)}
                className="ui-btn ui-btn-secondary h-11"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReassign}
                disabled={reassigning || !targetAssigneeId}
                className="ui-btn ui-btn-primary h-11"
              >
                {reassigning ? 'Reassigning...' : 'Confirm Reassign'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Edit Operational Details */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 ui-scrim backdrop-blur-xs">
          <div
            ref={editOpsDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-edit-ops-title"
            className="glass-modal w-full max-w-md p-6 space-y-4"
          >
            <h3 id="profile-edit-ops-title" className="text-base font-bold text-ui-ink">Edit Operational Details</h3>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="text-[13px] font-medium text-ui-muted block">Job Role</label>
                <select
                  value={editForm.jobRole}
                  onChange={(e) => setEditForm({ ...editForm, jobRole: e.target.value })}
                  className="ui-select w-full"
                >
                  <option value="">Select Job Role...</option>
                  {JOB_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-step-limit" className="text-[13px] font-medium text-ui-muted block">Active-step limit (steps due in a week)</label>
                <input
                  id="edit-step-limit"
                  type="number"
                  min="1"
                  max="20"
                  step="1"
                  value={editForm.activeStepLimit}
                  onChange={(e) =>
                    setEditForm({ ...editForm, activeStepLimit: parseInt(e.target.value, 10) || 4 })
                  }
                  className="ui-input w-full"
                />
              </div>

              <div>
                <label className="text-[13px] font-medium text-ui-muted block">Reason for Change</label>
                <input
                  type="text"
                  placeholder="e.g. Workload rebalancing, role update"
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  className="ui-input w-full"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="ui-btn ui-btn-secondary h-11"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="ui-btn ui-btn-primary h-11"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Edit Profile with OTP Verification & Admin-Only Email Lock */}
      {showEditProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 ui-scrim backdrop-blur-md animate-in fade-in duration-200">
          <div
            ref={editProfileDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-edit-title"
            className="glass-modal w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-ui-line shrink-0">
              <div>
                <h3 id="profile-edit-title" className="text-base sm:text-lg font-bold text-ui-ink">
                  {isSelf ? 'Edit Your Profile' : `Edit Profile: ${profile.name}`}
                </h3>
                <p className="text-xs text-ui-muted font-medium">
                  {isSelf
                    ? 'Keep your personal details, contact info and skills up to date'
                    : 'Administrator edit for team member personal details'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditProfileModal(false)}
                aria-label="Close"
                className="ui-icon-btn"
                title="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body / Scrollable Form */}
            <form onSubmit={handleSaveProfile} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Alert Feedback */}
              {profileError && (
                <div className="p-3.5 rounded-2xl status-tint status-changes text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-semibold">{profileError}</span>
                </div>
              )}
              {profileSuccess && (
                <div className="p-3.5 rounded-2xl status-tint status-approved text-xs flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-semibold">{profileSuccess}</span>
                </div>
              )}

              {/* Photo Avatar Preview & Action */}
              <div className="p-4 rounded-2xl bg-white/60 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <Avatar
                    url={profile.avatarUrl}
                    name={profile.name}
                    size="md"
                    className="border-2 border-white shadow-xs"
                  />
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Profile Picture</h4>
                    <p className="text-[11px] text-ui-muted">
                      Standard circular avatar shown across teams
                    </p>
                  </div>
                </div>
                {(isSelf || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => setIsCropModalOpen(true)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold shadow-2xs transition-all flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Change Photo</span>
                  </button>
                )}
              </div>

              {/* Identity Section: Legal Name & Preferred Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Full Legal Name <span className="text-ui-ink" aria-hidden="true">*</span>
                  </label>
                  <input
                    type="text"
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="ui-input w-full"
                    placeholder="e.g. Test Writer One"
                    required
                  />
                  <span className="text-[10px] text-ui-muted mt-1 block">
                    Official name used in reports and formal records.
                  </span>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Preferred Name / Nickname
                  </label>
                  <input
                    type="text"
                    value={profileForm.preferredName}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, preferredName: e.target.value })
                    }
                    className="ui-input w-full"
                    placeholder="e.g. Alex"
                  />
                  <span className="text-[10px] text-ui-muted mt-1 block">
                    Displayed across calendar, assignment cards & chat.
                  </span>
                </div>
              </div>

              {/* Email Section (Admin only editable; User locked with explanation) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-ui-muted" />
                    <span>Registered Email Address</span>
                  </label>
                  {isAdmin && !isSelf ? (
                    <span className="status-chip status-waiting text-[11px] font-semibold px-2 py-0.5">
                      Admin Email Override
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 flex items-center gap-1">
                      <Lock className="w-2.5 h-2.5 text-ui-muted" /> Registered Email (Locked)
                    </span>
                  )}
                </div>

                {isAdmin && !isSelf ? (
                  <>
                    <input
                      type="email"
                      value={profileForm.email}
                      onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                      className="ui-input w-full"
                      required
                    />
                    <p className="text-xs text-ui-text font-medium mt-1">
                      ⚠️ Modifying official email changes the user login credentials.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="relative">
                      <input
                        type="email"
                        value={profileForm.email}
                        readOnly
                        disabled
                        className="ui-input w-full pr-10 cursor-not-allowed"
                      />
                      <Lock className="w-4 h-4 text-ui-muted absolute right-3 top-3" />
                    </div>
                    <div className="mt-1.5 p-2 rounded-xl bg-white/60 text-[11px] text-ui-muted flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-ui-muted shrink-0" />
                      <span>
                        Registered email cannot be changed by the user. Contact an administrator to
                        request an email update.
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Mobile Phone Number & OTP Verification */}
              <div className="p-4 rounded-2xl bg-white/60 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-ui-muted" />
                    <span>Mobile Phone Number</span>
                    <span className="text-ui-ink" aria-hidden="true">*</span>
                  </label>
                  {PHONE_VERIFICATION_REQUIRED &&
                    (isPhoneVerified ? (
                      <span className="status-chip status-approved text-[11px] font-semibold px-2 py-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Verified
                      </span>
                    ) : (
                      <span className="status-chip status-waiting text-[11px] font-semibold px-2 py-0.5">
                        Verification Required
                      </span>
                    ))}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <input
                      type="tel"
                      value={profileForm.phone}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      placeholder="+919876543210"
                      className="ui-input w-full"
                    />
                  </div>

                  {needsCode && (
                    <button
                      type="button"
                      onClick={handleSendPhoneOtp}
                      disabled={
                        otpSending ||
                        otpCountdown > 0 ||
                        !profileForm.phone.replace(/[\s\-\(\)]/g, '')
                      }
                      className="ui-btn ui-btn-primary h-11"
                    >
                      {otpSending ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending code...</span>
                        </>
                      ) : otpCountdown > 0 ? (
                        `Resend in ${otpCountdown}s`
                      ) : otpSent ? (
                        'Resend code'
                      ) : (
                        'Send code'
                      )}
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-ui-muted">
                  Enter mobile number with country code (e.g. +91 9876543210 or 9000000011).
                  {PHONE_VERIFICATION_REQUIRED && ' To save a new number, verify it with a 6-digit code sent to your registered email.'}
                </p>

                {needsCode && !otpSent && otpError && (
                  <p className="text-xs font-semibold rounded-lg px-2 py-1 status-tint status-changes">{otpError}</p>
                )}

                {/* OTP Verification Box */}
                {needsCode && otpSent && (
                  <div className="p-3.5 rounded-2xl bg-white border border-ui-line shadow-2xs space-y-3 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ui-ink">
                        Enter the 6-digit code
                      </span>
                    </div>
                    <p className="text-[11px] text-ui-muted">
                      {otpSentTo
                        ? `We sent a 6-digit code to ${otpSentTo}`
                        : 'We sent a 6-digit code to your registered email.'}
                    </p>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="123456"
                        className="ui-input w-36 text-center"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyPhoneOtp}
                        disabled={otpVerifying || otpCode.trim().length !== 6}
                        className="ui-btn ui-btn-primary h-11"
                      >
                        {otpVerifying ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Verify Code</span>
                          </>
                        )}
                      </button>
                    </div>

                    {otpError && (
                      <p className="text-xs font-semibold rounded-lg px-2 py-1 status-tint status-changes">{otpError}</p>
                    )}
                    {otpSuccess && (
                      <p className="text-xs font-semibold rounded-lg px-2 py-1 status-tint status-approved">{otpSuccess}</p>
                    )}
                  </div>
                )}
              </div>

              {/* WhatsApp Number with Sync Checkbox */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-ui-ink" />
                    <span>WhatsApp Number</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-slate-600 select-none">
                    <input
                      type="checkbox"
                      checked={profileForm.sameAsPhone}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setProfileForm((prev) => ({
                          ...prev,
                          sameAsPhone: checked,
                          whatsappNumber: checked ? prev.phone : prev.whatsappNumber,
                        }));
                      }}
                      className="rounded text-ui-ink focus:ring-ui-ink"
                    />
                    <span>Same as mobile number</span>
                  </label>
                </div>
                <input
                  type="tel"
                  disabled={profileForm.sameAsPhone}
                  value={profileForm.whatsappNumber}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, whatsappNumber: e.target.value })
                  }
                  placeholder="+919876543210"
                  className={`ui-input w-full ${profileForm.sameAsPhone ? 'opacity-60 cursor-not-allowed' : ''}`}
                />
              </div>

              {/* Bio / About */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">About / Bio</label>
                  <span className="text-[10px] text-ui-muted font-medium">
                    {profileForm.about.length} / 500 characters
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={profileForm.about}
                  onChange={(e) => setProfileForm({ ...profileForm, about: e.target.value })}
                  placeholder="Share a short summary of your background, interests and creative strengths..."
                  className="ui-input ui-textarea w-full resize-none"
                />
              </div>

              {/* Languages Spoken (Max 5) */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Languages Spoken (Max 5)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {profileForm.languages.map((lang) => (
                    <span
                      key={lang}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/70 text-ui-ink text-xs font-bold border border-ui-line"
                    >
                      {lang}
                      <button
                        type="button"
                        onClick={() => removeLanguage(lang)}
                        className="p-0.5 rounded-full hover:bg-white text-ui-ink"
                        title={`Remove ${lang}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  {profileForm.languages.length === 0 && (
                    <span className="text-xs text-ui-muted italic">No languages added yet.</span>
                  )}
                </div>
                {profileForm.languages.length < 5 && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={languageInput}
                      onChange={(e) => setLanguageInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addLanguage();
                        }
                      }}
                      placeholder="e.g. English, Hindi, Spanish"
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium"
                    />
                    <button
                      type="button"
                      onClick={addLanguage}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              {/* Skills Tags (Max 10) */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Skills & Expertise Tags (Max 10)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {profileForm.skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-bold border border-slate-200"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeSkill(skill)}
                        className="p-0.5 rounded-full hover:bg-slate-200 text-slate-600"
                        title={`Remove ${skill}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  {profileForm.skills.length === 0 && (
                    <span className="text-xs text-ui-muted italic">No skill tags added yet.</span>
                  )}
                </div>
                {profileForm.skills.length < 10 && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={skillInput}
                      onChange={(e) => setSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addSkill();
                        }
                      }}
                      placeholder="e.g. Copywriting, Premiere Pro, Figma"
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium"
                    />
                    <button
                      type="button"
                      onClick={addSkill}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-ui-line">
                <button
                  type="button"
                  onClick={() => setShowEditProfileModal(false)}
                  className="ui-btn ui-btn-secondary h-11"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    savingProfile ||
                    (PHONE_VERIFICATION_REQUIRED &&
                      Boolean(profileForm.phone.replace(/[\s\-\(\)]/g, '')) &&
                      profileForm.phone.replace(/[\s\-\(\)]/g, '') !==
                        initialPhone.replace(/[\s\-\(\)]/g, '') &&
                      !isPhoneVerified)
                  }
                  className="ui-btn ui-btn-primary h-11"
                >
                  {savingProfile ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Profile...</span>
                    </>
                  ) : (
                    <span>Save Profile Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Avatar Crop Modal */}
      {isCropModalOpen && (
        <AvatarCropModal
          isOpen={isCropModalOpen}
          onClose={() => setIsCropModalOpen(false)}
          currentAvatarUrl={profile.avatarUrl}
          onAvatarUpdated={(newUrl) => {
            setProfile((prev: any) => (prev ? { ...prev, avatarUrl: newUrl } : prev));
          }}
        />
      )}
    </div>
  );
};
