import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Guard (Phase UI-S, Soft UI): no frosted glass outside the sign-in and password pages, and no
 * one-off shadows or radii. Use the tokens instead: shadow-ui-card / shadow-ui-raised and
 * rounded-ui-panel / -card / -inner / -control / -full.
 *
 * Counted in every source file under src (tests skipped):
 *   blur   — backdrop-blur* classes and CSS backdrop-filter values other than none
 *   shadow — arbitrary Tailwind shadows, shadow-[...]
 *   radius — arbitrary Tailwind radii, rounded-[...] (incl. rounded-t-[...] etc.)
 */
const SRC = path.resolve(__dirname, '..');

const PATTERNS = {
  blur: /backdrop-blur(?![\w-]*-none)|backdrop-filter:\s*(?!none\b)[^;\s]/g,
  shadow: /(?<![\w-])shadow-\[/g,
  radius: /(?<![\w-])rounded(?:-[trblse]{1,2})?-\[/g,
};
type Kind = keyof typeof PATTERNS;
type Counts = [blur: number, shadow: number, radius: number];

/** The sign-in and password pages keep their glass look (and its own radii). */
const AUTH_EXEMPT = new Set([
  'components/auth/AuthShell.tsx',
  'pages/LoginPage.tsx',
  'pages/SetPasswordPage.tsx',
]);

/**
 * Ratchet: what is still left for Batch B. A count may only go down; when you remove one,
 * lower the number here (the test says so). Batch B ends with this list empty.
 */
const PENDING: Record<string, Counts> = {
  'components/AvatarCropModal.tsx': [1, 0, 0],
  'components/ErrorBoundary.tsx': [1, 0, 0],
  'components/PersonWorkHistoryDrawer.tsx': [1, 0, 0],
  'components/PersonWorkHistoryView.tsx': [1, 0, 0],
  'components/ProfileView.tsx': [2, 0, 0],
  'components/RatingsFeedbackSection.tsx': [9, 0, 0],
  'pages/WelcomePage.tsx': [1, 0, 0],
  'pages/admin/ActivityFeed.tsx': [1, 0, 0],
  'pages/calendar/CalendarPage.tsx': [1, 0, 0],
  'pages/calendar/PlansTab.tsx': [3, 1, 0],
  'pages/calendar/TrackerTab.tsx': [3, 0, 0],
  'pages/calendar/plan-grid/PlanGrid.tsx': [0, 0, 2],
  'pages/calendar/plan-grid/PlanGridReview.tsx': [1, 0, 0],
  'pages/calendar/plan-review/PlanReviewMode.tsx': [0, 3, 0],
  'pages/chat/EmojiPicker.tsx': [2, 0, 0],
  'pages/chat/MediaCardPlayer.tsx': [1, 0, 0],
  'pages/feedback/review-studio/DocumentViewer.tsx': [2, 0, 0],
  'pages/feedback/review-studio/ImageViewer.tsx': [2, 0, 0],
  'pages/feedback/review-studio/ReviewSections.tsx': [0, 2, 0],
  'pages/feedback/review-studio/ReviewStudioPage.tsx': [1, 0, 0],
  'pages/issues/IssuesBlockersPage.tsx': [3, 0, 0],
  'pages/team/WorkerProfilePage.tsx': [3, 0, 0],
  'pages/work/MyWorkPage.tsx': [1, 0, 0],
  'pages/work/workspaces/ClipCard.tsx': [1, 0, 0],
  'pages/work/workspaces/UploadManager.tsx': [1, 0, 0],
  'pages/work/writing-studio/TeleprompterModal.tsx': [1, 0, 0],
  'pages/work/writing-studio/WritingStudioPage.tsx': [1, 0, 0],
  'pages/work/writing-studio/WritingStudioRibbon.tsx': [1, 0, 0],
  'pages/work/writing-studio/WritingStudioSidebar.tsx': [1, 0, 0],
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === 'node_modules') continue;
      out.push(...sourceFiles(p));
    } else if (/\.(tsx?|jsx?|css)$/.test(e.name) && !/\.test\.|\.spec\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}

function countAll(): Map<string, Counts> {
  const found = new Map<string, Counts>();
  for (const file of sourceFiles(SRC)) {
    const rel = path.relative(SRC, file).split(path.sep).join('/');
    if (AUTH_EXEMPT.has(rel)) continue;
    const src = fs.readFileSync(file, 'utf8');
    const counts = (Object.keys(PATTERNS) as Kind[]).map((k) => (src.match(PATTERNS[k]) || []).length) as Counts;
    if (counts.some((n) => n > 0)) found.set(rel, counts);
  }
  return found;
}

describe('Soft UI guard', () => {
  it('the patterns catch what they should and nothing else', () => {
    const n = (k: Kind, s: string) => (s.match(PATTERNS[k]) || []).length;
    expect(n('blur', 'a backdrop-blur-md b backdrop-blur')).toBe(2);
    expect(n('blur', 'backdrop-blur-none')).toBe(0);
    expect(n('blur', 'backdrop-filter: blur(8px);')).toBe(1);
    expect(n('blur', 'backdrop-filter: none; -webkit-backdrop-filter: none;')).toBe(0);
    expect(n('shadow', 'shadow-[0_1px_2px_red] hover:shadow-[0_0_0] shadow-ui-card')).toBe(2);
    expect(n('radius', 'rounded-[24px] rounded-t-[8px] rounded-ui-card rounded-full')).toBe(2);
  });

  it('adds no new backdrop blur (outside sign-in/password), arbitrary shadow or arbitrary radius', () => {
    const problems: string[] = [];
    const found = countAll();
    for (const [file, counts] of found) {
      const allowed = PENDING[file] ?? [0, 0, 0];
      (Object.keys(PATTERNS) as Kind[]).forEach((k, i) => {
        if (counts[i] > allowed[i]) problems.push(`${file}: ${counts[i]} ${k} (allowed ${allowed[i]}) — use the ui tokens`);
      });
    }
    expect(problems).toEqual([]);
  });

  it('the pending list only shrinks: lower a count here once it is fixed', () => {
    const found = countAll();
    const stale: string[] = [];
    for (const [file, allowed] of Object.entries(PENDING)) {
      const counts = found.get(file) ?? [0, 0, 0];
      (Object.keys(PATTERNS) as Kind[]).forEach((k, i) => {
        if (counts[i] < allowed[i]) stale.push(`${file}: ${k} is now ${counts[i]}, lower PENDING from ${allowed[i]}`);
      });
    }
    expect(stale).toEqual([]);
  });
});
