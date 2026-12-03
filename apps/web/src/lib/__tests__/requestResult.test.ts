import { describe, it, expect, vi, afterEach } from 'vitest';
import { announceResult, wasRequested, REQUEST_SENT_TEXT } from '../requestResult';
import { toast } from '../uiFeedback';

describe('request or applied: announceResult', () => {
  afterEach(() => vi.restoreAllMocks());

  it('editRequested true → an info message that it went to the approver, never a success', () => {
    const info = vi.spyOn(toast, 'info');
    const success = vi.spyOn(toast, 'success');
    expect(announceResult({ editRequested: true, request: { status: 'pending' } }, 'Saved.')).toBe(true);
    expect(info).toHaveBeenCalledWith(expect.stringContaining(REQUEST_SENT_TEXT));
    expect(REQUEST_SENT_TEXT).toBe('Sent to the approver for approval');
    expect(success).not.toHaveBeenCalled();
  });

  it('editRequested false (or missing) → the success message with what changed', () => {
    const info = vi.spyOn(toast, 'info');
    const success = vi.spyOn(toast, 'success');
    expect(announceResult({ editRequested: false }, 'Publish date changed.')).toBe(false);
    expect(announceResult(undefined, 'Step skipped.')).toBe(false);
    expect(success.mock.calls.map((c) => c[0])).toEqual(['Publish date changed.', 'Step skipped.']);
    expect(info).not.toHaveBeenCalled();
    expect(wasRequested(null)).toBe(false);
  });
});
