import fs from 'fs';
import path from 'path';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { formatShortDateTime } from '@mmp/shared';
import { StepSubmitDialog } from '../StepSubmitDialog';
import { ShootDetailsNote } from '../ShootDetails';
import { topicOfTitle } from '../SubmitConfirm';
import { MyWorkPage } from '../../pages/work/MyWorkPage';
import { WorkDetailPage } from '../../pages/work/WorkDetailPage';
import { ReviewHubPage } from '../../pages/feedback/ReviewHubPage';
import { ReviewStudioPage } from '../../pages/feedback/review-studio/ReviewStudioPage';
import { ShootWorkspace } from '../../pages/work/workspaces/ShootWorkspace';
import { EditWorkspace } from '../../pages/work/workspaces/EditWorkspace';
import { DesignWorkspace } from '../../pages/work/workspaces/DesignWorkspace';
import { PostWorkspace } from '../../pages/work/workspaces/PostWorkspace';
import { EarlierOutputsViewer } from '../../pages/work/workspaces/EarlierOutputsViewer';
import { WritingStudioPage } from '../../pages/work/writing-studio/WritingStudioPage';
import * as authContext from '../../context/AuthContext';
import * as apiModule from '../../lib/api';

/**
 * SC1: every submit asks for confirmation first (with "Proceed without link" and the Shoot
 * warning), sends once, and never after Cancel. Shoot details are entered after Start and shown
 * to the reviewer and the editor.
 */
vi.mock('../../context/AuthContext', async (orig) => ({ ...(await orig<typeof import('../../context/AuthContext')>()), useAuth: vi.fn() }));
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('../../hooks/useSocket', () => ({ useSocket: () => ({ on: () => () => {}, emit: vi.fn() }) }));

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;
const signIn = (role: string, _id: string) => useAuth.mockReturnValue({ user: { _id, id: _id, role, name: role }, hasPermission: () => true });

const LINK = 'https://drive.google.com/file/d/x/view';
const CODES = 'A001_C004\nA001_C007';
const DONE_AT = '2026-11-20T08:35:00.000Z'; // 14:05 IST
const SENDS = /\/(submit-link|submit|submit-clips|submissions)$|\/transition$/;
const sends = () => apiFetch.mock.calls.filter(([u, o]: any[]) => o?.method === 'POST' && SENDS.test(String(u)));
const bodyOf = (i = 0) => JSON.parse(sends()[i][1].body);
const confirmBox = () => screen.getByTestId('submit-confirm');
const confirm = () => fireEvent.click(screen.getByTestId('submit-confirm-ok'));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** The confirmation is open and nothing has been sent; confirming sends exactly once. */
const confirmsFirst = async (title: string, sent: () => number) => {
  expect(within(confirmBox()).getByRole('heading', { name: title })).toBeInTheDocument();
  expect(sent()).toBe(0);
  confirm();
  await waitFor(() => expect(sent()).toBe(1));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  signIn('executive', 'owner-1');
  apiFetch.mockResolvedValue({ data: {} });
});

const openDialog = (step: object, extra: object = {}) =>
  render(<StepSubmitDialog step={{ _id: 'w1', title: 'Spring reel - Shoot', stageKey: 'Shoot', status: 'In Progress', ...step }} onClose={vi.fn()} onDone={vi.fn()} {...extra} />);
const typeLink = (value = LINK) => fireEvent.change(document.getElementById('step-submit-link-0')!, { target: { value } });

describe('The confirmation', () => {
  it('normal case: names the step and the topic, [Cancel] and [Submit], no warning', async () => {
    openDialog({ title: 'Spring reel - Script', stageKey: 'Script' });
    typeLink();
    press('Submit for approval');
    expect(within(confirmBox()).queryByTestId('submit-confirm-warning')).not.toBeInTheDocument();
    expect(within(confirmBox()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cancel', 'Submit']);
    await confirmsFirst('Submit Script for Spring reel?', () => sends().length);
    await waitFor(() => expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument());
  });

  it('empty link: the warning, [Add link] closes it and focuses the field, [Proceed without link] submits', async () => {
    openDialog({ title: 'Spring reel - Edit', stageKey: 'Edit' });
    press('Edit done – Submit');
    expect(confirmBox()).toHaveTextContent('No link added. Submit without a link?');
    expect(within(confirmBox()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Add link', 'Proceed without link']);
    press('Add link');
    expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument();
    await waitFor(() => expect(document.getElementById('step-submit-link-0')).toHaveFocus());
    expect(sends()).toHaveLength(0);
    press('Edit done – Submit');
    press('Proceed without link');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(bodyOf()).toEqual({ links: [] });
  });

  it('Shoot with no codes: its own warning; with no link either, both in one dialog', async () => {
    openDialog({});
    press('Shoot done – Submit');
    expect(confirmBox()).toHaveTextContent('No link added. Submit without a link?');
    expect(confirmBox()).toHaveTextContent('No OK shot codes entered.');
    expect(within(confirmBox()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Add link', 'Proceed anyway']);
    press('Add link');
    typeLink();
    press('Shoot done – Submit');
    expect(confirmBox()).not.toHaveTextContent('No link added');
    expect(confirmBox()).toHaveTextContent('No OK shot codes entered.');
    press('Proceed anyway');
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(bodyOf()).toEqual({ links: [LINK] });
  });

  it('Cancel and Esc send nothing and leave the submit dialog open', () => {
    openDialog({ stageKey: 'Script', title: 'Spring reel - Script' });
    typeLink();
    press('Submit for approval');
    fireEvent.click(within(confirmBox()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument();
    press('Submit for approval');
    fireEvent.keyDown(confirmBox(), { key: 'Escape' });
    expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument();
    expect(screen.getByTestId('step-submit-dialog')).toBeInTheDocument();
    expect(sends()).toHaveLength(0);
  });

  it('a double click submits once; the buttons are disabled while it is sent', async () => {
    let finish: (v: unknown) => void = () => {};
    apiFetch.mockImplementation((url: string) => (String(url).endsWith('/submit-link') ? new Promise((r) => { finish = r; }) : Promise.resolve({ data: {} })));
    openDialog({ stageKey: 'Edit', title: 'Spring reel - Edit' });
    press('Edit done – Submit');
    const ok = screen.getByTestId('submit-confirm-ok');
    act(() => {
      ok.click();
      ok.click();
    });
    expect(ok).toBeDisabled();
    expect(ok).toHaveTextContent('Submitting...');
    fireEvent.keyDown(confirmBox(), { key: 'Escape' });
    expect(confirmBox()).toBeInTheDocument();
    expect(sends()).toHaveLength(1);
    await act(async () => finish({ data: {} }));
    expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument();
    expect(sends()).toHaveLength(1);
  });

  it('a Post step keeps its required live link, then confirms', async () => {
    openDialog({ stageKey: 'Post', title: 'Spring reel - Post' });
    press('Mark as posted');
    expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    typeLink('https://www.instagram.com/reel/abc/');
    press('Mark as posted');
    await confirmsFirst('Submit Post for Spring reel?', () => sends().length);
  });

  it('phone: full-width stacked buttons, 44px high', () => {
    openDialog({});
    press('Shoot done – Submit');
    for (const b of within(confirmBox()).getAllByRole('button')) {
      expect(b.className).toMatch(/\bh-11\b/);
      expect(b.className).toMatch(/\bw-full sm:w-auto\b/);
      expect(b.parentElement!.className).toMatch(/flex-col-reverse sm:flex-row/);
    }
  });

  it('the topic is the step title without its stage', () => {
    expect(topicOfTitle('Spring reel - Shoot', 'Shoot')).toBe('Spring reel');
    expect(topicOfTitle('Spring reel · Shoot', 'Shoot')).toBe('Spring reel');
    expect(topicOfTitle('How we Shoot', 'Shoot')).toBe('How we Shoot');
    expect(topicOfTitle('Post', 'Post')).toBe('Post');
    expect(topicOfTitle(undefined, 'Post')).toBe('');
  });
});

describe('Shoot draft (this browser only)', () => {
  const KEY = 'haca:shootDraft:w1';
  const CODES_LABEL = 'OK shot codes / camera file names';
  let store: Record<string, string>;
  const codesBox = () => screen.getByLabelText(CODES_LABEL) as HTMLTextAreaElement;
  const doneAt = () => screen.getByLabelText('Shoot done at') as HTMLInputElement;
  const type = (value: string) => fireEvent.change(codesBox(), { target: { value } });

  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
  });

  it('closing and reopening the dialog restores the codes and an edited time; nothing is sent', () => {
    const first = openDialog({});
    type(CODES);
    fireEvent.change(doneAt(), { target: { value: '2026-11-20T14:05' } });
    first.unmount();
    expect(JSON.parse(store[KEY])).toEqual({ okShotCodes: CODES, shootDoneAt: '2026-11-20T14:05' });
    openDialog({});
    expect(codesBox()).toHaveValue(CODES);
    expect(doneAt()).toHaveValue('2026-11-20T14:05');
    expect(apiFetch.mock.calls.filter(([, o]: any[]) => o?.method && o.method !== 'GET')).toHaveLength(0);
  });

  it('saves shortly after the last change; an untouched time is not kept; emptied codes remove the draft', () => {
    vi.useFakeTimers();
    try {
      openDialog({});
      type('A001');
      type('A001_C004');
      expect(store[KEY]).toBeUndefined();
      act(() => { vi.advanceTimersByTime(400); });
      expect(JSON.parse(store[KEY])).toEqual({ okShotCodes: 'A001_C004' });
      type('');
      act(() => { vi.advanceTimersByTime(400); });
      expect(store).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });

  it('a successful submit clears the draft, also after closing; a failed one keeps it', async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/submit-link')) throw new Error('Server is busy');
      return { data: {} };
    });
    const failed = openDialog({});
    typeLink();
    type(CODES);
    press('Shoot done – Submit');
    confirm();
    expect(await screen.findByText('Server is busy')).toBeInTheDocument();
    failed.unmount();
    expect(JSON.parse(store[KEY]).okShotCodes).toBe(CODES);

    apiFetch.mockReset().mockResolvedValue({ data: {} });
    const onDone = vi.fn();
    const sent = openDialog({}, { onDone });
    typeLink();
    press('Shoot done – Submit');
    confirm();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(bodyOf()).toEqual({ links: [LINK], okShotCodes: CODES });
    sent.unmount();
    expect(store).toEqual({});
    openDialog({});
    expect(codesBox()).toHaveValue('');
  });

  it("another step's dialog does not show it", () => {
    const first = openDialog({});
    type(CODES);
    first.unmount();
    const other = openDialog({ _id: 'w2' });
    expect(codesBox()).toHaveValue('');
    other.unmount();
    expect(Object.keys(store)).toEqual([KEY]);
  });

  it('Shoot workspace: the same draft, kept when the submit failed and cleared when it went through', async () => {
    const clip = { _id: 'c1', stageItemId: 'w1', kind: 'video', url: LINK, title: 'Wide', status: 'uploaded', tags: [], order: 1 };
    apiFetch.mockImplementation(async (url: string) => ({ data: url.endsWith('/clips') ? { clips: [clip] } : {} }));
    const first = openDialog({});
    type(CODES);
    first.unmount();
    // The page shows the error itself and answers false.
    const onSubmit = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(undefined);
    render(<ShootWorkspace workItem={{ id: 'w1', title: 'Spring reel - Shoot', stageKey: 'Shoot', status: 'In Progress' }} onSubmit={onSubmit} />);
    await screen.findByText('1 clip ready');
    expect(codesBox()).toHaveValue(CODES);
    press('Submit for approval');
    confirm();
    await waitFor(() => expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(store[KEY]).toBeDefined();
    expect(screen.queryByText(/Footage submitted for review/)).not.toBeInTheDocument();
    press('Submit for approval');
    confirm();
    expect(await screen.findByText(/Footage submitted for review/)).toBeInTheDocument();
    expect(store).toEqual({});
  });

  it.each([
    ['storage that throws', () => { const fail = () => { throw new Error('blocked'); }; return { getItem: fail, setItem: fail, removeItem: fail }; }],
    ['no storage at all', () => undefined],
    ['a damaged draft', () => ({ getItem: () => '{not json', setItem: () => {}, removeItem: () => {} })],
  ])('%s: the dialog still opens and submits', async (_name, storage) => {
    vi.stubGlobal('localStorage', storage());
    const onDone = vi.fn();
    const { unmount } = openDialog({}, { onDone });
    expect(codesBox()).toHaveValue('');
    typeLink();
    type(CODES);
    press('Shoot done – Submit');
    confirm();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(bodyOf().okShotCodes).toBe(CODES);
    expect(() => unmount()).not.toThrow();
  });
});

describe('Shoot details', () => {
  it('hidden before Start and on other steps, shown after Start', () => {
    const { unmount } = openDialog({ status: 'Not Started' });
    expect(screen.queryByTestId('shoot-details-fields')).not.toBeInTheDocument();
    unmount();
    const other = openDialog({ stageKey: 'Edit' });
    expect(screen.queryByTestId('shoot-details-fields')).not.toBeInTheDocument();
    other.unmount();
    openDialog({});
    expect(screen.getByLabelText('OK shot codes / camera file names')).toHaveAttribute('placeholder', 'e.g. A001_C004, A001_C007 — one per line or comma-separated');
    expect((screen.getByLabelText('Shoot done at') as HTMLInputElement).value).not.toBe('');
  });

  it('sends the codes and a changed time; refuses a future time, one before Start, and over 2000 characters', async () => {
    const now = Date.now();
    const ist = (ms: number) => new Date(ms + 330 * 60000).toISOString().slice(0, 16);
    openDialog({ startedAt: new Date(now - 3 * 3600000).toISOString() });
    typeLink();
    const codes = screen.getByLabelText('OK shot codes / camera file names');
    const at = screen.getByLabelText('Shoot done at');
    const refused = (text: string) => {
      expect(screen.getByText(text)).toBeInTheDocument();
      press('Shoot done – Submit');
      expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument();
    };
    fireEvent.change(codes, { target: { value: 'A'.repeat(2001) } });
    refused('Keep the OK shot codes under 2000 characters.');
    fireEvent.change(codes, { target: { value: CODES } });
    fireEvent.change(at, { target: { value: ist(now + 2 * 3600000) } });
    refused("The shoot done time can't be in the future.");
    fireEvent.change(at, { target: { value: ist(now - 5 * 3600000) } });
    refused("The shoot done time can't be before this step was started.");
    const value = ist(now - 3600000);
    fireEvent.change(at, { target: { value } });
    press('Shoot done – Submit');
    await confirmsFirst('Submit Shoot for Spring reel?', () => sends().length);
    expect(bodyOf()).toEqual({ links: [LINK], okShotCodes: CODES, shootDoneAt: new Date(`${value}:00+05:30`).toISOString() });
  });

  it('the read-only note shows both; nothing when a version has neither', () => {
    const { container, rerender } = render(<ShootDetailsNote />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ShootDetailsNote okShotCodes={CODES} shootDoneAt={DONE_AT} />);
    expect(screen.getByTestId('shoot-details-note')).toHaveTextContent('A001_C004 A001_C007');
    expect(screen.getByTestId('shoot-details-note')).toHaveTextContent(`Shoot done at${formatShortDateTime(DONE_AT)}`);
    expect(formatShortDateTime(DONE_AT)).toMatch(/^20 Nov.*14:05$/);
    rerender(<ShootDetailsNote okShotCodes="" shootDoneAt={DONE_AT} />);
    expect(screen.getByTestId('shoot-details-note')).toHaveTextContent('None entered');
  });
});

describe('Every submit entry point confirms before calling the API', () => {
  const at = (path: string, route: string, element: React.ReactElement) =>
    render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /><Route path="*" element={null} /></Routes></MemoryRouter>);
  const item = { _id: 'w1', title: 'Spring reel - Shoot', workType: 'Reel', stageKey: 'Shoot', stageOrder: 2, status: 'In Progress', startedAt: new Date(Date.now() - 3600000).toISOString(), deadline: '2031-11-05T00:00:00.000Z', priority: 'Normal', revisions: 0, isLocked: false, reviewRequired: true, ownerId: { _id: 'owner-1', name: 'Owner', role: 'executive' } };
  const submitShoot = async () => {
    fireEvent.click((await screen.findAllByRole('button', { name: /Shoot done – Submit/ }))[0]);
    const dialog = await screen.findByTestId('step-submit-dialog');
    fireEvent.submit(dialog.querySelector('form')!);
    await confirmsFirst('Submit Shoot for Spring reel?', () => sends().length);
    expect(String(sends()[0][0])).toBe('/api/work/w1/submit-link');
  };

  it('My Work', async () => {
    const data = { overdue: [], today: [{ ...item, ownerId: 'owner-1' }], thisWeek: [], upcoming: [], completed: [], stats: { activeCount: 1, overdueCount: 0, todayCount: 1, completedCount: 0, avgRevisions: 0 } };
    apiFetch.mockImplementation(async (url: string) => (url.includes('/my-work') ? { data } : { data: {} }));
    render(<MemoryRouter><MyWorkPage /></MemoryRouter>);
    await submitShoot();
  });

  it('Work Detail', async () => {
    apiFetch.mockImplementation(async (url: string) => (url === '/api/work/w1' ? { data: item } : { data: [] }));
    at('/work/w1', '/work/:id', <WorkDetailPage />);
    await submitShoot();
  });

  it('Review Hub (resubmit)', async () => {
    const hub = { viewer: 'worker', readOnly: false, tab: 'needs_my_action', tabs: [{ key: 'needs_my_action', label: 'Needs my action', group: 'todo', count: 1 }], total: 1, page: 1, pages: 1, itemsTotal: 1,
      items: [{ kind: 'sent_back', id: 'w1', stepId: 'w1', version: 1, title: 'Spring reel - Shoot', shortTitle: 'Spring reel', calendar: 'sm', calendarName: 'SM Calendar', step: 'Shoot', type: 'Reel', owner: 'Owner', reason: '', subState: 'rework', subStateLabel: 'Rework in progress', overdueDays: 0, canAct: true, link: '/work/w1' }] };
    apiFetch.mockImplementation(async (url: string) => (String(url).startsWith('/api/review-hub/v2') ? { data: hub } : { data: {} }));
    at('/feedback', '/feedback', <ReviewHubPage />);
    await submitShoot();
  });

  const studio = (sub: object, mainAction: string) => {
    const version = { _id: 's1', id: 's1', version: 1, kind: 'link', status: 'changes_requested', files: [], comments: [], workItemId: { ...item, calendar: 'sm' }, ...sub };
    const timeline = { step: { _id: 'w1', title: item.title, stageKey: 'Shoot', status: 'In Progress', reviewState: 'rework_in_progress', version: 1 }, mainAction: { kind: mainAction }, events: [] };
    apiFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/submissions?workItemId=w1') || url === '/api/submissions/review-queue') return [version];
      if (url === '/api/submissions/s1') return version;
      if (url.endsWith('/timeline')) return { data: timeline };
      if (url.endsWith('/delay-context')) return { data: {} };
      return [];
    });
    at('/work/w1/review', '/work/:id/review', <ReviewStudioPage />);
  };
  it('Review Studio, the owner (resubmit)', async () => {
    studio({}, 'resubmit');
    await submitShoot();
  });

  it('Review Studio shows the lead the OK shot codes and the shoot done time', async () => {
    signIn('creative_lead', 'lead-1');
    studio({ status: 'submitted', okShotCodes: CODES, shootDoneAt: DONE_AT }, 'review');
    const note = await screen.findByTestId('review-step-fields');
    expect(note).toHaveTextContent('OK shot codes');
    expect(note).toHaveTextContent('Shoot done at');
    expect(note).toHaveTextContent('A001_C004 A001_C007');
    expect(note).toHaveTextContent(formatShortDateTime(DONE_AT));
  });

  it('Shoot workspace: the fields only after Start; the codes go with the clips', async () => {
    const clip = { _id: 'c1', stageItemId: 'w1', kind: 'video', url: LINK, title: 'Wide', status: 'uploaded', tags: [], order: 1 };
    apiFetch.mockImplementation(async (url: string) => ({ data: url.endsWith('/clips') ? { clips: [clip] } : {} }));
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const view = (status: string) => <ShootWorkspace workItem={{ id: 'w1', title: 'Spring reel - Shoot', stageKey: 'Shoot', status }} onSubmit={onSubmit} />;
    const { rerender } = render(view('Not Started'));
    await screen.findByText('1 clip ready');
    expect(screen.queryByTestId('shoot-details-fields')).not.toBeInTheDocument();
    rerender(view('In Progress'));
    press('Submit for approval');
    expect(confirmBox()).toHaveTextContent('No OK shot codes entered.');
    expect(confirmBox()).not.toHaveTextContent('No link added');
    press('Cancel');
    fireEvent.change(screen.getByLabelText('OK shot codes / camera file names'), { target: { value: CODES } });
    press('Submit for approval');
    await confirmsFirst('Submit Shoot for Spring reel?', () => onSubmit.mock.calls.length);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ videoUrls: [LINK], okShotCodes: CODES });
  });

  it('Edit workspace: confirms, and shows the Shoot details with the footage', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EditWorkspace workItem={{ id: 'w2', title: 'Spring reel - Edit', stageKey: 'Edit', status: 'In Progress' }} shootDetails={{ okShotCodes: CODES, shootDoneAt: DONE_AT }} onSubmit={onSubmit} />);
    press(/Google Drive link instead/);
    fireEvent.change(screen.getByLabelText(/Final cut as a Google Drive link/), { target: { value: LINK } });
    press('Submit for Approval');
    await confirmsFirst('Submit Edit for Spring reel?', () => onSubmit.mock.calls.length);
    press(/Raw Footage/);
    expect(screen.getByTestId('shoot-details-note')).toHaveTextContent('A001_C004 A001_C007');
    expect(screen.getByTestId('shoot-details-note')).toHaveTextContent(formatShortDateTime(DONE_AT));
  });

  it('Design workspace', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<DesignWorkspace workItem={{ id: 'w3', title: 'Spring poster - Design', stageKey: 'Design' }} onSubmit={onSubmit} />);
    press(/Google Drive link/);
    fireEvent.change(screen.getByLabelText(/Google Drive link for one file/), { target: { value: LINK } });
    press('Add link as a file');
    press('Submit for Approval');
    await confirmsFirst('Submit Design for Spring poster?', () => onSubmit.mock.calls.length);
  });

  it('Post workspace', async () => {
    const onMarkAsPosted = vi.fn().mockResolvedValue(undefined);
    render(<PostWorkspace workItem={{ id: 'w4', title: 'Spring reel - Post', stageKey: 'Post' }} onMarkAsPosted={onMarkAsPosted} />);
    fireEvent.change(screen.getByLabelText(/Live Published Social URL/), { target: { value: 'https://www.instagram.com/reel/abc/' } });
    press('Mark as Posted');
    await confirmsFirst('Submit Post for Spring reel?', () => onMarkAsPosted.mock.calls.length);
  });

  it('Writing Studio: the document, and the link instead', async () => {
    const script = { ...item, title: 'Spring reel - Script', stageKey: 'Script' };
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/work/w1') return { data: script };
      if (url.endsWith('/draft')) return { data: { document: { htmlSnapshot: '<p>Scene one, the hostel gate.</p>' } } };
      if (url.endsWith('/editor-lock')) return { data: { locked: false } };
      return { data: [] };
    });
    at('/work/w1/writing-studio', '/work/:id/writing-studio', <WritingStudioPage />);
    const button = await screen.findByRole('button', { name: 'Submit for Approval' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await confirmsFirst('Submit Script for Spring reel?', () => sends().length);
    await waitFor(() => expect(screen.queryByTestId('submit-confirm')).not.toBeInTheDocument());

    press('Use a link instead');
    fireEvent.change(screen.getByLabelText('Google Drive or Docs link'), { target: { value: LINK } });
    press('Submit Link for Review');
    expect(confirmBox()).toBeInTheDocument();
    expect(sends()).toHaveLength(1);
    confirm();
    await waitFor(() => expect(sends()).toHaveLength(2));
    expect(bodyOf(1).linkUrl).toBe(LINK);
  });

  it('no other file sends a submission', () => {
    const src = path.resolve(__dirname, '../..');
    const senders: string[] = [];
    for (const name of fs.readdirSync(src, { recursive: true }) as string[]) {
      const file = name.replace(/\\/g, '/');
      if (!/\.tsx?$/.test(file) || file.includes('__tests__') || /\.test\./.test(file)) continue;
      const text = fs.readFileSync(path.join(src, name), 'utf8');
      if (/\/submit-link`|\/submit-clips`|\/api\/work\/\$\{id\}\/submit`|apiFetch\('\/api\/submissions',|toStatus: '(Published|Pending)'/.test(text)) senders.push(file.split('/').pop()!);
    }
    expect(senders.sort()).toEqual(['MediaWorkspacePage.tsx', 'ShootWorkspace.tsx', 'StepSubmitDialog.tsx', 'WritingStudioPage.tsx']);
  });
});

describe('The editor sees the Shoot details of the earlier step', () => {
  it('Work Detail: "From earlier steps"', async () => {
    const edit = { _id: 'w2', title: 'Spring reel - Edit', workType: 'Reel', stageKey: 'Edit', stageOrder: 3, status: 'In Progress', deadline: '2031-11-05T00:00:00.000Z', revisions: 0, ownerId: { _id: 'owner-1', name: 'Owner' },
      handoff: [{ workItemId: 'w0', stageKey: 'Script', version: 1, items: [] }, { workItemId: 'w1', stageKey: 'Shoot', version: 2, items: [], okShotCodes: CODES, shootDoneAt: DONE_AT }] };
    apiFetch.mockImplementation(async (url: string) => (url === '/api/work/w2' ? { data: edit } : { data: [] }));
    render(<MemoryRouter initialEntries={['/work/w2']}><Routes><Route path="/work/:id" element={<WorkDetailPage />} /></Routes></MemoryRouter>);
    const shoot = await screen.findByTestId('earlier-step-Shoot');
    expect(shoot).toHaveTextContent('A001_C004 A001_C007');
    expect(shoot).toHaveTextContent(formatShortDateTime(DONE_AT));
    expect(within(screen.getByTestId('earlier-step-Script')).queryByTestId('shoot-details-note')).not.toBeInTheDocument();
  });

  it('the earlier outputs viewer', () => {
    render(<EarlierOutputsViewer outputs={[{ id: 'w1', stageKey: 'Shoot', workerName: 'Owner', okShotCodes: CODES, shootDoneAt: DONE_AT }]} />);
    expect(screen.getByTestId('shoot-details-note')).toHaveTextContent('A001_C004 A001_C007');
  });
});
