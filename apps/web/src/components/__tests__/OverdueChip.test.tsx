import '@testing-library/jest-dom';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { overdueDays, formatOverdue } from '@mmp/shared';
import { OverdueChip, overdueLabel } from '../OverdueChip';

afterEach(() => vi.useRealTimers());

// overdueDays counts India (IST) calendar days, so every time here is written in IST:
// the tests then pass in any machine time zone (CI runs in UTC).
const ist = (d: string) => new Date(`${d}+05:30`);

describe('overdue days', () => {
  it('counts whole calendar days, ignoring the time of day', () => {
    expect(overdueDays(ist('2031-11-01T23:59:00'), ist('2031-11-09T00:01:00'))).toBe(8);
    expect(overdueDays(ist('2031-11-08T23:59:00'), ist('2031-11-09T00:01:00'))).toBe(1);
    expect(overdueDays(ist('2031-11-09T00:01:00'), ist('2031-11-09T23:00:00'))).toBe(0);
  });

  it('crosses month and year ends, and never goes negative', () => {
    expect(overdueDays(ist('2030-12-30T00:00:00'), ist('2031-01-02T00:00:00'))).toBe(3);
    expect(overdueDays(ist('2031-12-25T00:00:00'), ist('2031-11-09T00:00:00'))).toBe(0);
  });

  it('words the count', () => {
    expect(formatOverdue(0)).toBe('Overdue today');
    expect(formatOverdue(1)).toBe('Overdue by 1 day');
    expect(formatOverdue(8)).toBe('Overdue by 8 days');
  });

  it('the chip shows the days for its deadline', () => {
    vi.useFakeTimers();
    vi.setSystemTime(ist('2031-11-09T12:00:00'));
    render(<OverdueChip deadline={ist('2031-11-01T00:00:00')} />);
    expect(screen.getByText('Overdue by 8 days')).toHaveClass('status-chip', 'status-blocked');
    expect(overdueLabel(null)).toBe('Overdue');
  });
});
