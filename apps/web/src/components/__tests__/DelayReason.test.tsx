import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { DELAY_REASONS } from '@mmp/shared';
import { StepSubmitDialog } from '../StepSubmitDialog';
import { DelayReasonNote, DelayReasonChip, delayReasonText, upstreamText } from '../DelayReasonNote';
import * as apiModule from '../../lib/api';
import { TrackerRow } from '../../pages/calendar/tracker/TrackerRow';
import type { TrackerPiece } from '../../pages/calendar/tracker/trackerModel';

vi.mock('../../lib/api', () => ({ apiFetch: vi.fn() }));

/**
 * Delay reasons (display only): the submit dialog asks for one only when late, pre-selects
 * "Delayed by previous step" for an upstream delay and pre-fills a resubmit; the read-only note
 * and chip show "Late by N days — <category>: <note>" and the upstream cause.
 */
const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const context = (data: object) =>
  apiFetch.mockImplementation((url: string) => Promise.resolve(String(url).endsWith('/delay-context') ? { data } : { data: {} }));
const sent = (suffix: string) => {
  const call = apiFetch.mock.calls.find(([u]: any[]) => String(u).endsWith(suffix));
  return call ? JSON.parse(call[1].body) : null;
};
const DRIVE = 'https://drive.google.com/file/d/x/view';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Submit dialog: delay reason', () => {
  it('not late: the dialog is unchanged and no reason is sent', async () => {
    context({ late: false, daysLate: 0, upstream: null, lastReason: null });
    const onDone = vi.fn();
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Edit' }} onClose={vi.fn()} onDone={onDone} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/work/w1/delay-context'));
    expect(screen.queryByTestId('delay-reason-section')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit done – Submit' }));
    fireEvent.click(screen.getByTestId('submit-confirm-ok'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent('/submit-link')).toEqual({ links: [] });
  });

  it('late: says how late, requires a category and a 10-character note, then sends them', async () => {
    context({ late: true, daysLate: 2, upstream: null, lastReason: null });
    const onDone = vi.fn();
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Edit' }} onClose={vi.fn()} onDone={onDone} />);
    const section = await screen.findByTestId('delay-reason-section');
    expect(within(section).getByTestId('delay-late-line')).toHaveTextContent("You're submitting 2 days after the deadline.");
    const select = within(section).getByLabelText('Reason') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value).filter(Boolean)).toEqual([...DELAY_REASONS]);
    expect(select.value).toBe('');

    const submit = screen.getByRole('button', { name: 'Edit done – Submit' });
    fireEvent.click(submit);
    expect(await screen.findByText('Choose a delay reason.')).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'Technical issue' } });
    fireEvent.change(within(section).getByLabelText(/What happened/), { target: { value: 'too short' } });
    fireEvent.click(submit);
    expect(await screen.findByText('Write at least 10 characters about the delay.')).toBeInTheDocument();
    expect(sent('/submit-link')).toBeNull();

    fireEvent.change(within(section).getByLabelText(/What happened/), { target: { value: '  The laptop crashed twice  ' } });
    fireEvent.click(submit);
    fireEvent.click(screen.getByTestId('submit-confirm-ok'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent('/submit-link')).toEqual({ links: [], delayReason: { category: 'Technical issue', note: 'The laptop crashed twice' } });
  });

  it('1 day late reads "1 day"', async () => {
    context({ late: true, daysLate: 1, upstream: null, lastReason: null });
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Script' }} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByTestId('delay-late-line')).toHaveTextContent("You're submitting 1 day after the deadline.");
  });

  it('upstream delay: names the previous step and its owner (first name), and pre-selects "Delayed by previous step"', async () => {
    context({ late: true, daysLate: 1, upstream: { stageKey: 'Script', ownerName: 'Asha Writer', daysLate: 3 }, lastReason: null });
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Shoot' }} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByTestId('delay-upstream-line')).toHaveTextContent('Previous step (Script, Asha) was approved 3 days late.');
    expect((screen.getByLabelText('Reason') as HTMLSelectElement).value).toBe('Delayed by previous step');
  });

  it('arrived late: "This step reached you N days after its deadline", and "Delayed by previous step" pre-selected', async () => {
    context({ late: true, daysLate: 2, upstream: { kind: 'arrived_late', daysLate: 2 }, lastReason: null });
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Script' }} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByTestId('delay-upstream-line')).toHaveTextContent('This step reached you 2 days after its deadline.');
    expect((screen.getByLabelText('Reason') as HTMLSelectElement).value).toBe('Delayed by previous step');
  });

  it('resubmit: pre-fills the last reason', async () => {
    context({ late: true, daysLate: 4, upstream: null, lastReason: { category: 'Brief unclear', note: 'The brief changed twice' } });
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Edit' }} resubmit onClose={vi.fn()} onDone={vi.fn()} />);
    await screen.findByTestId('delay-reason-section');
    expect((screen.getByLabelText('Reason') as HTMLSelectElement).value).toBe('Brief unclear');
    expect((screen.getByLabelText(/What happened/) as HTMLTextAreaElement).value).toBe('The brief changed twice');
  });

  it('Post (the same dialog): a late post sends the reason with the transition', async () => {
    context({ late: true, daysLate: 1, upstream: null, lastReason: null });
    const onDone = vi.fn();
    render(<StepSubmitDialog step={{ _id: 'p1', stageKey: 'Post' }} onClose={vi.fn()} onDone={onDone} />);
    const section = await screen.findByTestId('delay-reason-section');
    fireEvent.change(screen.getByLabelText('Live post link'), { target: { value: 'https://www.instagram.com/reel/abc/' } });
    fireEvent.change(within(section).getByLabelText('Reason'), { target: { value: 'Leave / personal' } });
    fireEvent.change(within(section).getByLabelText(/What happened/), { target: { value: 'I was on leave on Monday' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark as posted' }));
    fireEvent.click(screen.getByTestId('submit-confirm-ok'));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(sent('/transition')).toEqual({ toStatus: 'Published', publishedUrl: 'https://www.instagram.com/reel/abc/', delayReason: { category: 'Leave / personal', note: 'I was on leave on Monday' } });
  });

  it('when the API says a reason is needed (the day turned), the section opens', async () => {
    apiFetch.mockImplementation((url: string) => {
      if (String(url).endsWith('/delay-context')) return Promise.resolve({ data: { late: false, daysLate: 0, upstream: null, lastReason: null } });
      return Promise.reject(Object.assign(new Error('This is 1 day after the deadline. Give a delay reason: a category and a short note.'), { code: 'DELAY_REASON_REQUIRED', details: { daysLate: 1 } }));
    });
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Script' }} onClose={vi.fn()} onDone={vi.fn()} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/work/w1/delay-context'));
    fireEvent.change(screen.getByLabelText('Link'), { target: { value: DRIVE } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    fireEvent.click(screen.getByTestId('submit-confirm-ok'));
    expect(await screen.findByTestId('delay-late-line')).toHaveTextContent('1 day after the deadline');
  });
});

describe('Read-only display', () => {
  const reason = { category: 'Delayed by previous step', note: 'The script came late', daysLate: 2, upstream: { stageKey: 'Script', ownerName: 'Asha Writer', daysLate: 3 } };

  it('texts', () => {
    expect(delayReasonText(reason)).toBe('Late by 2 days — Delayed by previous step: The script came late');
    expect(upstreamText(reason)).toBe('Caused by Script (Asha Writer) approved 3 days late');
    expect(delayReasonText({ ...reason, daysLate: 1 })).toBe('Late by 1 day — Delayed by previous step: The script came late');
    expect(upstreamText({ ...reason, upstream: null })).toBe('');
    expect(upstreamText({ ...reason, upstream: { kind: 'arrived_late', daysLate: 1 } })).toBe('Reached the owner 1 day after its deadline');
  });

  it('the note shows both lines; nothing without a reason', () => {
    const { rerender } = render(<DelayReasonNote reason={reason} />);
    expect(screen.getByTestId('delay-reason-note')).toHaveTextContent('Late by 2 days — Delayed by previous step: The script came late');
    expect(screen.getByTestId('delay-reason-upstream')).toHaveTextContent('Caused by Script (Asha Writer) approved 3 days late');
    rerender(<DelayReasonNote reason={null} />);
    expect(screen.queryByTestId('delay-reason-note')).not.toBeInTheDocument();
  });

  it('the chip carries the reason in its tooltip', () => {
    render(<DelayReasonChip reason={reason} />);
    const chip = screen.getByTestId('delay-reason-chip');
    expect(chip).toHaveAttribute('title', 'Late by 2 days — Delayed by previous step: The script came late. Caused by Script (Asha Writer) approved 3 days late');
  });

  it('Tracker row: a chip on the step with the reason in its tooltip; none without a reason', () => {
    const piece = (stage: Record<string, unknown>): TrackerPiece =>
      ({
        _id: 'p1', topic: 'Campus reel', postingDate: '2034-03-20T00:00:00.000Z', contentType: 'Reel', pipeline: 'reel_a', rowStatus: 'approved',
        stages: [{ _id: 's1', stageKey: 'Shoot', stageOrder: 1, status: 'Feedback', dueDate: '2034-03-18', isLocked: false, isSkipped: false, revisions: 0, ownerId: { _id: 'o1', name: 'Ravi Shooter' }, timeLabels: [], ...stage }],
      }) as unknown as TrackerPiece;
    const props = { canAssign: false, canManageSteps: false, onOpenTimeline: vi.fn(), onAssign: vi.fn(), onChangeDate: vi.fn(), onToggleSkip: vi.fn(), onOpenPerson: vi.fn() };
    const { unmount } = render(<ul><TrackerRow piece={piece({ delayReasons: [{ ...reason, category: 'Brief unclear', note: 'Older one' }, reason] })} {...props} /></ul>);
    expect(screen.getByTestId('delay-reason-chip')).toHaveAttribute('title', expect.stringContaining('Late by 2 days — Delayed by previous step: The script came late'));
    unmount();
    render(<ul><TrackerRow piece={piece({})} {...props} /></ul>);
    expect(screen.queryByTestId('delay-reason-chip')).not.toBeInTheDocument();
  });
});
