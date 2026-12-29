import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { HeaderChatAvatars, type ChatPerson } from './HeaderChatAvatars';
import {
  LayoutDashboard,
  BarChart3,
  Settings,
  Search,
  LogOut,
  ShieldCheck,
  KeyRound,
  Users,
  FileText,
  Film,
  Calendar,
  CheckSquare,
  Menu,
  X,
  AlertCircle,
  Bell,
  MessageSquare,
  Megaphone,
  Activity,
  ChevronRight,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { NotificationCenter } from './NotificationCenter';
import { NotificationToastContainer } from './NotificationToast';
import { UserMenuDropdown } from './UserMenuDropdown';
import { Avatar } from './Avatar';
import { BrandLogo } from './brand/BrandLogo';
import { AmbientBackground } from './ambient/AmbientBackground';
import { usePageTitle } from '../hooks/usePageTitle';
import { BRAND } from '@mmp/shared';
import { useAccess } from '../lib/access';
import { reportPresence } from '../lib/presenceReporter';
import { useReviewHubBadge } from '../lib/reviewHubCounts';
import { useHeaderChat } from '../lib/chatChannels';
import { useWorkChangedSync } from '../lib/workQueries';
import { ROLE_LABELS } from '@mmp/shared';

/** How long the mobile drawer's slide-out runs (.mobile-drawer in index.css). */
const MOBILE_DRAWER_EXIT_MS = 220;

interface LayoutProps {
  children: React.ReactNode;
  /** Focused workspace (plan grid): the header stays as is; the sidebar is hidden and the content uses the full width. */
  focusMode?: boolean;
}

interface NavItem {
  id: string;
  label: string;
  path: string;
  description: string;
  icon: React.ElementType;
  show: boolean;
  badge?: number;
  activeMatcher: (pathname: string) => boolean;
}

interface NavCategory {
  id: string;
  label: string;
  items: NavItem[];
}

interface SidebarItem {
  id: string;
  icon: React.ElementType;
  label: string;
  path: string;
  active: boolean;
  show?: boolean;
  badge?: number;
}

export const Layout: React.FC<LayoutProps> = ({ children, focusMode = false }) => {
  const { user, logout } = useAuth();
  const access = useAccess();
  const usesChat = access.can('chat.use') || access.can('chat.read');
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  // Faces and unread total for the header chat link: people from your own recent chats (nothing you
  // cannot already see). Phase PERF: one cached query, refreshed by chat socket events, not per route.
  const headerChat = useHeaderChat(Boolean(user) && usesChat, String(user?.id || user?._id || ''));
  const chatUnreadCount = headerChat.unread;
  const chatPeople: ChatPerson[] = headerChat.people;
  const chatTeamMore = headerChat.more;
  // Phase PERF: the Team Chat faces load on idle, or as soon as the user reaches for chat.
  const loadChatMembers = headerChat.loadMembers;
  useEffect(() => {
    if (location.pathname.startsWith('/chat')) loadChatMembers();
  }, [location.pathname, loadChatMembers]);
  // Live step updates (work:changed): refresh the cached work screens.
  useWorkChangedSync();
  const [headerHidden, setHeaderHidden] = useState(false);

  // Hide the header while scrolling down, reveal it when scrolling up / near the top
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y < 80) setHeaderHidden(false);
      else if (y > lastY + 4) setHeaderHidden(true);
      else if (y < lastY - 4) setHeaderHidden(false);
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  // Keyboard shortcuts: Esc closes overlays, Cmd/Ctrl+K toggles search
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowSearchModal(false);
        setShowMobileMenu(false);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setShowSearchModal((prev) => !prev);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close the mobile menu on page route change
  useEffect(() => {
    setShowMobileMenu(false);
  }, [location.pathname]);

  // The drawer stays mounted for its slide-out after it closes (MOBILE_DRAWER_EXIT_MS, matching
  // .mobile-drawer in index.css). While closing it is no longer a dialog: inert, no role, no clicks.
  const [mobileMenuMounted, setMobileMenuMounted] = useState(false);
  useEffect(() => {
    if (showMobileMenu) {
      setMobileMenuMounted(true);
      // Reopened mid swipe-close: drop the swipe's inline position so the slide-in runs again.
      const panel = drawerPanelRef.current;
      if (panel) {
        panel.style.animation = '';
        panel.style.transition = '';
        panel.style.transform = '';
      }
      return;
    }
    const timer = window.setTimeout(() => setMobileMenuMounted(false), MOBILE_DRAWER_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [showMobileMenu]);

  // Swipe the drawer to the left to close it; it follows the finger and springs back on a short swipe.
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const drawerSwipe = useRef<{ x: number; y: number; dx: number; dragging: boolean; locked: boolean } | null>(null);
  const onDrawerTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    drawerSwipe.current = { x: t.clientX, y: t.clientY, dx: 0, dragging: false, locked: false };
  };
  const onDrawerTouchMove = (e: React.TouchEvent) => {
    const s = drawerSwipe.current;
    const panel = drawerPanelRef.current;
    if (!s || !panel || s.locked) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (!s.dragging) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // A vertical move is a scroll of the menu, not a swipe.
      if (Math.abs(dy) > Math.abs(dx) || dx > 0) {
        s.locked = true;
        return;
      }
      s.dragging = true;
      panel.style.animation = 'none';
      panel.style.transition = 'none';
    }
    s.dx = Math.min(0, dx);
    panel.style.transform = `translate3d(${s.dx}px, 0, 0)`;
  };
  const onDrawerTouchEnd = () => {
    const s = drawerSwipe.current;
    const panel = drawerPanelRef.current;
    drawerSwipe.current = null;
    if (!s || !s.dragging || !panel) return;
    if (s.dx < -Math.min(80, panel.offsetWidth * 0.3)) {
      panel.style.transition = 'transform 200ms cubic-bezier(0.4, 0, 1, 1)';
      panel.style.transform = 'translate3d(calc(-100% - 16px), 0, 0)';
      setShowMobileMenu(false);
    } else {
      panel.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.transform = 'translate3d(0, 0, 0)';
    }
  };

  // While the menu drawer is open the page behind it does not scroll.
  useEffect(() => {
    if (!showMobileMenu) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [showMobileMenu]);

  // Role flags
  const isTeamMember = access.isOwnScope;
  // Planner navigation (calendar.plan, not the locked admin); access requests (user.approve).
  const isSmManager = access.can('calendar.plan') && !access.isSuperuser;
  const isCreativeHead = access.can('review.decide') && !access.isSuperuser;
  const isAdmin = access.can('user.approve');
  const managesAccess = access.can('settings.access.manage');
  const watchesPresence = access.can('user.manage');

  // Live Status (admin): tell the server which section this tab is on.
  useEffect(() => {
    reportPresence();
  }, [location.pathname]);
  // Review Hub, Team Workload, Issues, Team Directory and chat follow permissions (the Viewer has none of them).
  const seesReviewHub = isTeamMember || access.can('feedback.view_all') || access.can('review.read_all');
  const seesPeople = access.can('people.view');

  // Pending Access Requests Count Badge for Admin
  const [pendingAccessCount, setPendingAccessCount] = useState<number>(0);
  useEffect(() => {
    if (isAdmin) {
      apiFetch<{ data: any[] }>('/admin/access-requests?status=pending')
        .then((res) => {
          setPendingAccessCount(res.data?.length || 0);
        })
        .catch(() => {});
    }
  }, [isAdmin]);

  // H4 Review Hub badge: the /v2/counts total this person must act on (hidden at 0 and for
  // read-only roles). One shared query; see lib/reviewHubCounts.
  const reviewHubBadge = useReviewHubBadge(seesReviewHub);

  // Landing page path and label
  const landingPath = isTeamMember ? '/my-work' : '/dashboard';
  const landingLabel = isTeamMember ? 'My Work' : 'Dashboard';
  const isLandingActive = isTeamMember
    ? (location.pathname.startsWith('/my-work') || location.pathname === '/')
    : (['/dashboard', '/'].includes(location.pathname));

  // Role-specific Navigation Categories
  const navCategories: NavCategory[] = useMemo(() => {
    if (isTeamMember) {
      return [
        {
          id: 'workspace',
          label: 'Planning',
          items: [
            {
              id: 'my-work',
              label: 'My Work',
              path: '/my-work',
              description: 'Personal stage assignments, deliverables & submissions',
              icon: CheckSquare,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/my-work') || p === '/' || p.startsWith('/todo'),
            },
            {
              id: 'calendar',
              label: 'Creative Calendar',
              path: '/calendar',
              description: 'Own scheduled deliverables & deadlines',
              icon: Calendar,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/calendar'),
            },
            {
              id: 'published',
              label: 'Published',
              path: '/published',
              description: 'Posted deliverables with their live posts',
              icon: Megaphone,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/published'),
            },
            {
              id: 'feedback',
              label: 'Review Hub',
              path: '/feedback',
              description: 'Your steps in review and their history',
              icon: FileText,
              show: true,
              badge: reviewHubBadge,
              activeMatcher: (p: string) => p.startsWith('/feedback'),
            },
            {
              id: 'notifications',
              label: 'Notifications',
              path: '/notifications',
              description: 'System alerts and assignments',
              icon: Bell,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/notifications'),
            },
          ],
        },
      ];
    }

    if (isSmManager) {
      return [
        {
          id: 'schedule',
          label: 'Schedule',
          items: [
            {
              id: 'my-work',
              label: 'My Work',
              path: '/my-work',
              description: 'Personal assignments, posting deliverables & publishing tasks',
              icon: CheckSquare,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/my-work') || p.startsWith('/todo'),
            },
            {
              id: 'calendar',
              label: 'Creative Calendar',
              path: '/calendar',
              description: 'Creative production & deliverable schedule',
              icon: Calendar,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/calendar'),
            },
            {
              id: 'published',
              label: 'Published',
              path: '/published',
              description: 'Posted deliverables with their live posts',
              icon: Megaphone,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/published'),
            },
            {
              id: 'work-items',
              label: 'Work',
              path: '/work',
              description: 'Production deliverables',
              icon: Film,
              show: true,
              activeMatcher: (p: string) => p === '/work' || p.startsWith('/work/'),
            },
          ],
        },
        {
          id: 'operations',
          label: 'Operations',
          items: [
            {
              id: 'feedback',
              label: 'Review Hub',
              path: '/feedback',
              description: 'Your plans and steps sent back, and what waits for the approver',
              icon: FileText,
              show: seesReviewHub,
              badge: reviewHubBadge,
              activeMatcher: (p: string) => p.startsWith('/feedback'),
            },
            {
              id: 'workload',
              label: 'Team Workload',
              path: '/workload',
              description: 'Capacity rollups & workload bands',
              icon: Users,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/workload'),
            },
            {
              id: 'issues',
              label: 'Issues and Blockers',
              path: '/issues',
              description: 'Active blockers & revision flags',
              icon: AlertCircle,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/issues'),
            },
            {
              id: 'reports',
              label: 'Reports',
              path: '/reports',
              description: 'Deliverables & performance reporting',
              icon: BarChart3,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/reports'),
            },
          ],
        },
        {
          id: 'organization',
          label: 'Organization',
          items: [
            {
              id: 'team',
              label: 'Team Directory',
              path: '/team',
              description: 'Team directory, capacity & worker performance profiles',
              icon: Users,
              show: true,
              activeMatcher: (p: string) => p.startsWith('/team'),
            },
          ],
        },
      ];
    }

    // creative_lead/growth_lead, creative_head/production_head, admin
    const cats: NavCategory[] = [
      {
        id: 'schedule',
        label: 'Workspace',
        items: [
          {
            id: 'calendar',
            label: 'Creative Calendar',
            path: '/calendar',
            description: 'Creative production & deliverable schedule',
            icon: Calendar,
            show: true,
            activeMatcher: (p: string) => p.startsWith('/calendar'),
          },
          {
            id: 'published',
            label: 'Published',
            path: '/published',
            description: 'Posted deliverables with their live posts',
            icon: Megaphone,
            show: true,
            activeMatcher: (p: string) => p.startsWith('/published'),
          },
          {
            id: 'work-items',
            label: 'Work',
            path: '/work',
            description: 'Production deliverables',
            icon: Film,
            show: true,
            activeMatcher: (p: string) => p === '/work' || p.startsWith('/work/'),
          },
          {
            id: 'feedback',
            label: 'Review Hub',
            path: '/feedback',
            description: 'Review threads & revision history',
            icon: FileText,
            show: seesReviewHub,
            badge: reviewHubBadge,
            activeMatcher: (p: string) => p.startsWith('/feedback'),
          },
        ],
      },
      {
        id: 'operations',
        label: 'Operations',
        items: [
          {
            id: 'workload',
            label: 'Team Workload',
            path: '/workload',
            description: 'Capacity rollups & workload bands',
            icon: Users,
            show: seesPeople,
            activeMatcher: (p: string) => p.startsWith('/workload'),
          },
          {
            id: 'issues',
            label: 'Issues and Blockers',
            path: '/issues',
            description: 'Active blockers & revision flags',
            icon: AlertCircle,
            show: seesPeople,
            activeMatcher: (p: string) => p.startsWith('/issues'),
          },
          {
            id: 'reports',
            label: 'Reports',
            path: '/reports',
            description: 'Planned, completed, pending and why delays happened',
            icon: BarChart3,
            show: true,
            activeMatcher: (p: string) => p.startsWith('/reports'),
          },
        ],
      },
      {
        id: 'people-org',
        label: 'Organization',
        items: [
          {
            id: 'team',
            label: 'Team Directory',
            path: '/team',
            description: 'Team directory, capacity & worker performance profiles',
            icon: Users,
            show: seesPeople,
            activeMatcher: (p: string) => p.startsWith('/team') || p.startsWith('/people') || p.startsWith('/admin/users'),
          },
          ...(isAdmin
            ? [
                {
                  id: 'access-requests',
                  label: 'Access Requests',
                  path: '/admin/access-requests',
                  description: 'Pending user access & onboarding invites',
                  icon: ShieldCheck,
                  show: true,
                  badge: pendingAccessCount > 0 ? pendingAccessCount : undefined,
                  activeMatcher: (p: string) => p.startsWith('/admin/access-requests'),
                },
              ]
            : []),
          ...(watchesPresence
            ? [
                {
                  id: 'live-status',
                  label: 'Live Status',
                  path: '/admin/live',
                  description: 'Who is on the portal right now',
                  icon: Activity,
                  show: true,
                  activeMatcher: (p: string) => p.startsWith('/admin/live'),
                },
              ]
            : []),
          ...(managesAccess
            ? [
                {
                  id: 'access-approvals',
                  label: 'Access & Approvals',
                  path: '/settings/access',
                  description: 'Roles, calendar limits and who approves, reviews and posts',
                  icon: KeyRound,
                  show: true,
                  activeMatcher: (p: string) => p.startsWith('/settings/access'),
                },
              ]
            : []),
        ],
      },
    ];
    return cats;
  }, [user?.role, isAdmin, managesAccess, watchesPresence, isSmManager, isCreativeHead, isTeamMember, seesReviewHub, seesPeople, pendingAccessCount, reviewHubBadge]);

  // Flatten accessible items for quick search jump
  const allSearchableItems = [
    {
      id: isTeamMember ? 'my-work' : 'dashboard',
      label: landingLabel,
      path: landingPath,
      description: isTeamMember ? 'Personal priority queue & actions' : 'KPIs, priorities & creative overview',
      icon: isTeamMember ? CheckSquare : LayoutDashboard,
      category: 'Workspace',
    },
    ...navCategories.flatMap((cat) =>
      cat.items
        .filter((it) => it.show)
        .map((it) => ({
          ...it,
          category: cat.label,
        }))
    ),
  ];

  const filteredSearchItems = searchQuery.trim()
    ? [
        {
          id: 'search-tasks-direct',
          label: `Search tasks & content for "${searchQuery.trim()}"`,
          path: `/work?search=${encodeURIComponent(searchQuery.trim())}`,
          description: 'Jump to Work items and content matching this query',
          icon: Search,
          category: 'Tasks & Content',
        },
        ...allSearchableItems.filter(
          (it) =>
            it.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
            it.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
            it.category.toLowerCase().includes(searchQuery.toLowerCase())
        ),
      ]
    : allSearchableItems.slice(0, 6);

  // Left sidebar icons per role
  const sidebarItems: SidebarItem[] = useMemo(() => {
    if (isTeamMember) {
      return [
        { id: 'my-work', icon: CheckSquare, label: 'My Work', path: '/my-work', active: location.pathname.startsWith('/my-work') || location.pathname.startsWith('/todo') },
        { id: 'calendar', icon: Calendar, label: 'Creative Calendar', path: '/calendar', active: location.pathname.startsWith('/calendar') },
        { id: 'published', icon: Megaphone, label: 'Published', path: '/published', active: location.pathname.startsWith('/published') },
        { id: 'feedback', icon: FileText, label: 'Review Hub', path: '/feedback', active: location.pathname.startsWith('/feedback'), badge: reviewHubBadge },
        { id: 'notifications', icon: Bell, label: 'Notifications', path: '/notifications', active: location.pathname.startsWith('/notifications') },
      ];
    }

    if (isSmManager) {
      return [
        { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard', active: isLandingActive },
        { id: 'my-work', icon: CheckSquare, label: 'My Work', path: '/my-work', active: location.pathname.startsWith('/my-work') || location.pathname.startsWith('/todo') },
        { id: 'calendar', icon: Calendar, label: 'Creative Calendar', path: '/calendar', active: location.pathname.startsWith('/calendar') },
        { id: 'published', icon: Megaphone, label: 'Published', path: '/published', active: location.pathname.startsWith('/published') },
        { id: 'work', icon: Film, label: 'Work', path: '/work', active: location.pathname === '/work' || location.pathname.startsWith('/work/') },
        // H4: the SM Manager's to-do (sent back to them, waiting for the approver) with its badge.
        { id: 'feedback', icon: FileText, label: 'Review Hub', path: '/feedback', active: location.pathname.startsWith('/feedback'), badge: reviewHubBadge },
        { id: 'workload', icon: Users, label: 'Team Workload', path: '/workload', active: location.pathname.startsWith('/workload') },
        { id: 'issues', icon: AlertCircle, label: 'Issues and Blockers', path: '/issues', active: location.pathname.startsWith('/issues') },
        { id: 'reports', icon: BarChart3, label: 'Reports', path: '/reports', active: location.pathname.startsWith('/reports') },
        { id: 'team', icon: Users, label: 'Team Directory', path: '/team', active: location.pathname.startsWith('/team') },
      ];
    }

    // Marketing Head, Production Head, Creative Manager, Marketing Growth Manager, Viewer, admin
    const items: SidebarItem[] = [
      { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard', active: isLandingActive },
      { id: 'calendar', icon: Calendar, label: 'Creative Calendar', path: '/calendar', active: location.pathname.startsWith('/calendar') },
      { id: 'published', icon: Megaphone, label: 'Published', path: '/published', active: location.pathname.startsWith('/published') },
      { id: 'work', icon: Film, label: 'Work', path: '/work', active: location.pathname === '/work' || location.pathname.startsWith('/work/') },
      { id: 'feedback', icon: FileText, label: 'Review Hub', path: '/feedback', active: location.pathname.startsWith('/feedback'), badge: reviewHubBadge },
      { id: 'workload', icon: Users, label: 'Team Workload', path: '/workload', active: location.pathname.startsWith('/workload') },
      { id: 'issues', icon: AlertCircle, label: 'Issues and Blockers', path: '/issues', active: location.pathname.startsWith('/issues') },
      { id: 'reports', icon: BarChart3, label: 'Reports', path: '/reports', active: location.pathname.startsWith('/reports') },
      { id: 'team', icon: Users, label: 'Team Directory', path: '/team', active: location.pathname.startsWith('/team') || location.pathname.startsWith('/people') || location.pathname.startsWith('/admin/users') },
    ].filter((it) => (it.id === 'feedback' ? seesReviewHub : ['workload', 'issues', 'team'].includes(it.id) ? seesPeople : true));

    if (isAdmin) {
      items.push({
        id: 'access',
        icon: ShieldCheck,
        label: 'Access Requests',
        path: '/admin/access-requests',
        active: location.pathname.startsWith('/admin/access-requests'),
        badge: pendingAccessCount > 0 ? pendingAccessCount : undefined,
      });
    }
    if (watchesPresence) {
      items.push({
        id: 'live-status',
        icon: Activity,
        label: 'Live Status',
        path: '/admin/live',
        active: location.pathname.startsWith('/admin/live'),
      });
    }
    if (managesAccess) {
      items.push({
        id: 'access-approvals',
        icon: KeyRound,
        label: 'Access & Approvals',
        path: '/settings/access',
        active: location.pathname.startsWith('/settings/access'),
      });
    }

    return items;
  }, [user?.role, location.pathname, isLandingActive, isTeamMember, isSmManager, isAdmin, managesAccess, watchesPresence, pendingAccessCount, reviewHubBadge]);

  // Current page name for the header (sidebar is the single source of navigation)
  const PAGE_TITLE_FALLBACKS: Array<[string, string]> = [
    ['/admin/live', 'Live Status'],
    ['/profile', 'Profile'],
    ['/settings', 'Settings'],
    ['/chat', 'Team Chat'],
    ['/notifications', 'Notifications'],
  ];
  const currentPageTitle =
    sidebarItems.find((item) => item.active)?.label ??
    PAGE_TITLE_FALLBACKS.find(([prefix]) => location.pathname.startsWith(prefix))?.[1] ??
    '';
  usePageTitle(currentPageTitle);

  return (
    <div className="shell-min-h flex flex-col text-ui-text" data-testid="app-shell">
      {/* The sign-in page's light streaks behind every page (decorative, behind the content). */}
      <AmbientBackground />
      {/* 1. Top Navigation Bar (64px) */}
      <header
        className={`shell-scope sticky top-0 z-40 transition-transform duration-300 ease-out ${
          headerHidden && !showMobileMenu ? '-translate-y-full' : 'translate-y-0'
        }`}
      >
        <div className="max-w-[1520px] mx-auto px-3 sm:px-6 pb-2">
        <div className="flex items-start justify-between gap-1.5 sm:gap-3">
          {/* Left pill: menu toggle (below lg), brand logo, current page */}
          <div className="mt-2 flex items-center gap-1.5 sm:gap-3 min-w-0 h-12 pl-1 sm:pl-3 pr-4 sm:pr-6 rounded-full shell-header shadow-ui-card">
            <button
              onClick={() => setShowMobileMenu((prev) => !prev)}
              aria-label="Toggle navigation menu"
              aria-expanded={showMobileMenu}
              className="lg:hidden shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-ui-muted hover:text-ui-ink hover:bg-ui-card-hover transition-colors"
            >
              {showMobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <Link
              to="/"
              className="flex items-center group min-h-[44px] min-w-[44px] justify-center sm:justify-start shrink-0 transition-opacity duration-200 hover:opacity-80"
              title={BRAND.fullName}
              data-testid="header-brand"
            >
              <BrandLogo size="sm" variant="mark" className="sm:hidden" />
              <BrandLogo size="xs" variant="full" className="hidden sm:block" />
            </Link>

            {currentPageTitle && (
              <div className="hidden sm:flex items-center gap-3 min-w-0">
                <span className="h-5 w-px bg-ui-line" aria-hidden="true" />
                <span className="text-sm font-semibold text-ui-ink truncate">{currentPageTitle}</span>
              </div>
            )}
          </div>

          {/* Center: labelled segments (Search | Team Chat) */}
          <div className="hidden md:flex flex-1 justify-center min-w-0">
            {/* Tab hanging from the top edge, with inverted (concave) top corners */}
            <div className="relative flex items-center w-full max-w-[760px] h-16 px-4 shell-header border-t-0 rounded-b-ui-panel">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0 -left-8 w-8 h-8"
                style={{ background: 'radial-gradient(circle at 0 100%, transparent 31.5px, var(--shell-surface) 32px)' }}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0 -right-8 w-8 h-8"
                style={{ background: 'radial-gradient(circle at 100% 100%, transparent 31.5px, var(--shell-surface) 32px)' }}
              />
              {/* Search: looks like a standard search field, opens the quick search */}
              <button
                type="button"
                onClick={() => setShowSearchModal(true)}
                title="Search tasks and content (Ctrl K)"
                aria-label="Search tasks and content"
                className="group flex-1 min-w-0 flex items-center gap-2.5 h-11 lg:h-10 pl-4 pr-2 rounded-full bg-ui-inset border border-ui-line text-left hover:bg-ui-card-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ui-ink transition-colors"
              >
                <Search className="w-4 h-4 shrink-0 text-ui-muted group-hover:text-ui-ink transition-colors" />
                <span className="flex-1 min-w-0 truncate text-sm text-ui-muted">Search tasks and content…</span>
                <kbd className="hidden lg:inline-flex items-center h-6 px-2 rounded-full border border-ui-line bg-ui-card text-[10px] font-semibold text-ui-muted font-sans">
                  Ctrl K
                </kbd>
              </button>

              <span className="mx-3 h-6 w-px bg-ui-line shrink-0" aria-hidden="true" />

              {/* Team Chat: one line (icon, label, unread badge) with the people faces */}
              {usesChat && (
              <Link
                to="/chat"
                onPointerEnter={loadChatMembers}
                onFocus={loadChatMembers}
                onTouchStart={loadChatMembers}
                title="Team Chat"
                data-testid="top-bar-chat-btn"
                aria-label={chatUnreadCount > 0 ? `Team Chat, ${chatUnreadCount} unread` : 'Team Chat'}
                className={`shrink-0 flex items-center gap-2 h-11 pl-1.5 pr-2.5 rounded-full border bg-ui-card transition-[border-color,background-color] hover:bg-ui-card-hover ${
                  location.pathname.startsWith('/chat')
                    ? 'border-ui-ink ring-1 ring-ui-ink'
                    : 'border-ui-line-mid hover:border-ui-line-strong'
                }`}
              >
                {/* Dark rounded-square chat icon, with the unread count on its corner */}
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-ui-control bg-ui-ink text-white">
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  {chatUnreadCount > 0 && (
                    <span
                      data-testid="chat-unread-badge"
                      className="ui-count absolute -top-1.5 -right-1.5 px-1 min-w-[18px] h-[18px] text-[10px]"
                    >
                      {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                    </span>
                  )}
                </span>
                <HeaderChatAvatars people={chatPeople} moreCount={chatTeamMore} active={location.pathname.startsWith('/chat')} />
              </Link>
              )}
            </div>
          </div>

          {/* Right pill: Search/Chat (mobile), Notifications, Account */}
          <div className="mt-2 flex items-center gap-0.5 sm:gap-1.5 shrink-0 h-12 pl-1 sm:pl-2 pr-1 rounded-full shell-header shadow-ui-card">
            <button
              onClick={() => setShowSearchModal(true)}
              title="Search (⌘K)"
              aria-label="Search"
              className="flex md:hidden w-11 h-11 items-center justify-center rounded-full hover:bg-ui-card-hover text-ui-muted transition-all"
            >
              <Search className="w-4 h-4" />
            </button>
            {usesChat && (
            <Link
              to="/chat"
              onPointerEnter={loadChatMembers}
              onFocus={loadChatMembers}
              onTouchStart={loadChatMembers}
              title="Team Chat"
              aria-label="Team Chat"
              className={`relative hidden min-[390px]:flex md:hidden w-11 h-11 items-center justify-center rounded-full transition-all ${
                location.pathname.startsWith('/chat')
                  ? 'bg-ui-ink text-white'
                  : 'hover:bg-ui-card-hover text-ui-muted'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              {chatUnreadCount > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500" />
              )}
            </Link>
            )}

            {/* Notification Center */}
            <NotificationCenter />

            {/* User Avatar Menu Dropdown */}
            <div className="flex items-center pl-1 sm:pl-2 border-l border-ui-line">
              <UserMenuDropdown />
            </div>
          </div>
        </div>
        </div>

      </header>

        {/* Mobile Navigation Drawer Dropdown */}
        {(showMobileMenu || mobileMenuMounted) && (
          <div
            className="mobile-drawer lg:hidden fixed inset-0 z-50"
            data-state={showMobileMenu ? 'open' : 'closed'}
            {...(showMobileMenu
              ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Navigation menu', 'data-testid': 'mobile-nav-drawer' }
              : { 'aria-hidden': true, inert: '', 'data-testid': 'mobile-nav-drawer-closing' })}
          >
            <div
              className="mobile-drawer-scrim absolute inset-0 ui-scrim"
              data-testid={showMobileMenu ? 'mobile-nav-backdrop' : undefined}
              onClick={() => setShowMobileMenu(false)}
            />
            <div
              ref={drawerPanelRef}
              onTouchStart={onDrawerTouchStart}
              onTouchMove={onDrawerTouchMove}
              onTouchEnd={onDrawerTouchEnd}
              onTouchCancel={onDrawerTouchEnd}
              className="mobile-drawer-panel absolute left-2 top-[calc(0.5rem+env(safe-area-inset-top))] bottom-[calc(0.5rem+env(safe-area-inset-bottom))] w-[min(20rem,calc(100vw-3.5rem))] flex flex-col overflow-hidden rounded-ui-panel border border-ui-line bg-ui-card shadow-ui-raised"
            >
              {/* Brand and close */}
              <div className="shrink-0 flex items-center justify-between pl-5 pr-3 pt-4 pb-3">
                <BrandLogo size="sm" variant="full" />
                <button
                  type="button"
                  onClick={() => setShowMobileMenu(false)}
                  aria-label="Close navigation menu"
                  className="w-11 h-11 rounded-full flex items-center justify-center bg-ui-inset text-ui-ink transition-[background-color,transform] duration-150 hover:bg-ui-card-hover active:scale-95"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Who is signed in, with the three quick actions */}
              <div className="drawer-item shrink-0 mx-3 rounded-ui-inner bg-ui-inset p-2" style={{ '--i': 0 } as React.CSSProperties}>
                <Link
                  to="/profile"
                  onClick={() => setShowMobileMenu(false)}
                  className="flex items-center gap-3 min-h-[52px] rounded-ui-control px-2 transition-colors hover:bg-ui-card"
                >
                  <Avatar url={user?.avatarUrl} name={user?.name || 'User'} userId={user?._id || user?.id} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-ui-ink truncate">{user?.preferredName || user?.name || 'User'}</div>
                    <div className="text-xs text-ui-muted truncate">
                      {(ROLE_LABELS as Record<string, string>)[user?.role || ''] || 'Member'} · View profile
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0 text-ui-muted" aria-hidden="true" />
                </Link>
                <div className={`mt-2 grid gap-1.5 ${usesChat ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {usesChat && (
                    <Link
                      to="/chat"
                      onPointerEnter={loadChatMembers}
                      onFocus={loadChatMembers}
                      onTouchStart={loadChatMembers}
                      onClick={() => setShowMobileMenu(false)}
                      title="Team Chat"
                      className="relative flex items-center justify-center gap-1.5 min-h-[44px] rounded-full bg-ui-card text-xs font-semibold text-ui-ink transition-transform duration-150 active:scale-95"
                    >
                      <MessageSquare className="w-4 h-4" aria-hidden="true" />
                      Chat
                      {chatUnreadCount > 0 && (
                        <span className="absolute top-2 right-3 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-ui-card">
                          <span className="sr-only">Unread messages</span>
                        </span>
                      )}
                    </Link>
                  )}
                  <Link
                    to="/settings"
                    onClick={() => setShowMobileMenu(false)}
                    title="Settings"
                    className="flex items-center justify-center gap-1.5 min-h-[44px] rounded-full bg-ui-card text-xs font-semibold text-ui-ink transition-transform duration-150 active:scale-95"
                  >
                    <Settings className="w-4 h-4" aria-hidden="true" />
                    Settings
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setShowMobileMenu(false);
                      handleLogout();
                    }}
                    title="Sign out"
                    className="flex items-center justify-center gap-1.5 min-h-[44px] rounded-full bg-ui-card text-xs font-semibold text-rose-700 transition-transform duration-150 active:scale-95"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              </div>

              {/* Navigation: scrolls on its own, the header and profile stay put */}
              <nav aria-label="Main menu" className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-3 pb-4 no-scrollbar">
                {(() => {
                  let order = 1;
                  const item = (key: string, to: string, Icon: React.ElementType, label: string, active: boolean, badge?: number, testId?: string) => (
                    <Link
                      key={key}
                      to={to}
                      onClick={() => setShowMobileMenu(false)}
                      aria-current={active ? 'page' : undefined}
                      style={{ '--i': order++ } as React.CSSProperties}
                      className={`drawer-item drawer-link flex items-center gap-3 min-h-[48px] pl-1.5 pr-3 rounded-full text-[15px] ${
                        active ? 'drawer-link-active font-semibold' : 'font-medium'
                      }`}
                    >
                      <span className="drawer-icon w-9 h-9 shrink-0 rounded-full flex items-center justify-center">
                        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                      </span>
                      <span className="flex-1 min-w-0 truncate">{label}</span>
                      {badge !== undefined && badge > 0 && (
                        <span
                          data-testid={testId}
                          aria-label={`${badge} to do`}
                          className="ui-count ui-count-flat min-w-[22px] h-[22px] px-1.5 text-[11px]"
                        >
                          {badge}
                        </span>
                      )}
                    </Link>
                  );
                  return (
                    <>
                      {item('landing', landingPath, isTeamMember ? CheckSquare : LayoutDashboard, landingLabel, isLandingActive)}
                      {navCategories.map((cat) => {
                        const visible = cat.items.filter((it) => it.show);
                        if (visible.length === 0) return null;
                        return (
                          <div key={cat.id} className="mt-4">
                            <div className="drawer-item px-3 pb-1.5 text-[11px] font-semibold text-ui-muted uppercase tracking-wider" style={{ '--i': order++ } as React.CSSProperties}>
                              {cat.label}
                            </div>
                            <div className="space-y-0.5">
                              {visible.map((it) =>
                                item(it.id, it.path, it.icon, it.label, it.activeMatcher(location.pathname), it.badge, `menu-badge-${it.id}`)
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  );
                })()}
              </nav>
            </div>
          </div>
        )}


      {/* 2. Main Body with Fixed Left Icon Sidebar (72px) & Content Area */}
      <div
        className={
          focusMode
            ? 'flex-1 w-full min-w-0 px-2 sm:px-4 flex pt-3 pb-6'
            : 'flex-1 max-w-[1520px] w-full mx-auto px-4 sm:px-6 flex gap-6 pt-6 pb-12'
        }
      >
        {/* Left sidebar: 72px icon rail that widens on hover/keyboard focus to show labels.
            It is part of the flex row, so the main content resizes along with it. */}
        {!focusMode && (
        <aside
          className="group/sidebar hidden lg:flex flex-col shrink-0 self-start sticky top-24 h-[calc(100vh-120px)] w-[72px] hover:w-60 focus-within:w-60 py-4 px-[13px] shell-scope ui-rail rounded-ui-panel border shadow-ui-card overflow-hidden transition-[width] duration-200 ease-out hover:delay-75"
        >
            <nav aria-label="Sidebar navigation" className="flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto overflow-x-hidden no-scrollbar">
              {sidebarItems
                .filter((item) => item.show !== false)
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.id}
                      to={item.path}
                      aria-current={item.active ? 'page' : undefined}
                      className={`relative flex items-center h-11 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ui-rail ${
                        item.active
                          ? 'ui-rail-item ui-rail-item-active'
                          : 'ui-rail-item'
                      }`}
                    >
                      <span className="w-11 h-11 shrink-0 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className="flex-1 min-w-0 truncate whitespace-nowrap pr-3 text-[13px] font-semibold opacity-0 -translate-x-1 transition-all duration-150 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0">
                        {item.label}
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span data-testid={`rail-badge-${item.id}`} aria-label={`${item.badge} to do`} className="ui-count ui-count-on-rail absolute top-1 left-[26px] min-w-[16px] h-4 px-1 text-[10px]">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
            </nav>

            {/* Bottom: settings */}
            <div className="shrink-0 mt-3 pt-3 border-t ui-rail-divider">
              <Link
                to="/settings"
                aria-current={location.pathname.startsWith('/settings') ? 'page' : undefined}
                className={`flex items-center h-11 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ui-rail ${
                  location.pathname.startsWith('/settings')
                    ? 'ui-rail-item ui-rail-item-active'
                    : 'ui-rail-item'
                }`}
              >
                <span className="w-11 h-11 shrink-0 flex items-center justify-center">
                  <Settings className="w-5 h-5" />
                </span>
                <span className="flex-1 min-w-0 truncate whitespace-nowrap pr-3 text-[13px] font-semibold opacity-0 -translate-x-1 transition-all duration-150 group-hover/sidebar:opacity-100 group-hover/sidebar:translate-x-0 group-focus-within/sidebar:opacity-100 group-focus-within/sidebar:translate-x-0">
                  Settings
                </span>
              </Link>
            </div>
        </aside>
        )}

        {/* 3. Main Dynamic Content Container */}
        <main className="flex-1 min-w-0">
          {children}
        </main>
      </div>

      {/* Global Quick Search Modal */}
      {showSearchModal && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4 ui-scrim animate-in fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSearchModal(false);
          }}
        >
          <div className="glass-modal max-w-lg w-full p-4 shadow-ui-raised border border-ui-line">
            <div className="relative">
              <Search className="w-4 h-4 text-ui-muted absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                placeholder="Search tasks and content..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ui-input w-full pl-11"
              />
            </div>

            {/* Quick Results */}
            <div className="mt-3 space-y-1 max-h-64 overflow-y-auto divide-y divide-ui-line">
              {filteredSearchItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      navigate(item.path);
                      setShowSearchModal(false);
                      setSearchQuery('');
                    }}
                    className="w-full text-left flex items-center gap-3 p-2 rounded-ui-inner hover:bg-ui-card-hover transition-colors group"
                  >
                    <div className="w-8 h-8 rounded-full bg-ui-inset group-hover:bg-ui-ink group-hover:text-white flex items-center justify-center text-ui-muted transition-colors shrink-0">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-ui-ink">
                          {item.label}
                        </span>
                        <span className="text-[10px] text-ui-muted font-medium">
                          {item.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-ui-muted truncate">
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-3 text-[11px] text-ui-muted flex justify-between items-center mt-2 border-t border-ui-line">
              <span>Press ESC to close</span>
              <button
                onClick={() => {
                  setShowSearchModal(false);
                  setSearchQuery('');
                }}
                className="text-xs font-semibold text-ui-muted hover:text-ui-ink"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-time Toast Notifications */}
      <NotificationToastContainer />
    </div>
  );
};
