import '@testing-library/jest-dom';
import { describe as group, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { describe, timeAgo } from '../timeline';

/** The timeline helpers moved out of the old hub page (H4); the Review Hub and Review Studio use them. */
group('Review timeline helpers', () => {
  const H = 3600000;

  it('timeAgo wording', () => {
    const now = Date.now();
    expect(timeAgo(new Date(now - 10000).toISOString(), now)).toBe('just now');
    expect(timeAgo(new Date(now - 5 * 60000).toISOString(), now)).toBe('5m ago');
    expect(timeAgo(new Date(now - 3 * H).toISOString(), now)).toBe('3h ago');
    expect(timeAgo(new Date(now - 72 * H).toISOString(), now)).toBe('3d ago');
    expect(timeAgo(null)).toBe('');
  });

  it('a version sent without a link says so', () => {
    const line = describe({ kind: 'submitted', at: new Date().toISOString(), by: 'Shooter', version: 1, links: [], noLink: true });
    expect(line.title).toBe('Version 1 submitted by Shooter');
    render(<>{line.extra}</>);
    expect(screen.getByTestId('history-no-link')).toHaveTextContent('Submitted without a link — verify in person');
  });

  it('a legacy root cause is shown as saved', () => {
    expect(describe({ kind: 'classified', at: new Date().toISOString(), by: 'Earlier Lead', rootCause: 'Script change' })).toMatchObject({ title: 'Root cause classified by Earlier Lead', body: 'Script change' });
  });
});
