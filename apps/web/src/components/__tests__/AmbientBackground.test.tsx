import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from '../Layout';
import { AmbientBackground, AMBIENT_BACKGROUND_ENABLED } from '../ambient/AmbientBackground';
import { hexToRgb, INK_OPACITY, RIBBON_GROUND, RIBBON_INK_1, RIBBON_INK_2 } from '../ambient/RibbonGlowBackground';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'sm-1', name: 'Sam Manager', email: 'sam@haca.test', role: 'sm_manager' }, logout: vi.fn() }),
}));
vi.mock('../../lib/api', () => ({ apiFetch: vi.fn().mockResolvedValue({ data: [] }) }));

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Layout>
          <div>Page body</div>
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe('Ambient background', () => {
  it('shows behind every page (the sign-in light streaks)', () => {
    for (const path of ['/dashboard', '/my-work', '/work', '/calendar', '/team', '/settings', '/reports']) {
      const { unmount } = renderAt(path);
      const layer = screen.getByTestId('ambient-background');
      expect(layer.querySelector('.auth-streaks')).not.toBeNull();
      unmount();
    }
  });

  it('is decorative: fixed behind the content, hidden from screen readers, never takes a click', () => {
    render(<AmbientBackground />);
    const layer = screen.getByTestId('ambient-background');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer).toHaveClass('fixed', 'inset-0', '-z-10', 'pointer-events-none');
    // Phase UI-S: the ribbon is off by default; the layer is the flat app background.
    expect(AMBIENT_BACKGROUND_ENABLED).toBe(false);
    expect(layer).toHaveAttribute('data-ribbon', 'off');
    expect(layer.style.background).toBe('var(--ui-canvas)');
    // The sign-in page's streaks, same settings: inverted field, 55% opacity, pointer-transparent.
    const streaks = layer.querySelector('.auth-streaks') as HTMLElement;
    expect(streaks).toHaveClass('opacity-[0.55]');
    expect(streaks).toHaveStyle({ background: '#131210' });
    expect(layer.querySelector('canvas')).toHaveClass('pointer-events-none');
  });

  it('with the flag on, uses the ribbon ground and keeps the ribbon off the screen reader and the pointer', () => {
    render(<AmbientBackground enabled />);
    const layer = screen.getByTestId('ambient-background');
    expect(layer).toHaveAttribute('data-ribbon', 'on');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer).toHaveClass('pointer-events-none');
    expect(layer).toHaveStyle({ background: RIBBON_GROUND });
  });

  it('sits on the app canvas colour with grey ribbons, light enough to keep text readable', () => {
    // Same ground as every other page (--ui-canvas, #ECEDEF).
    expect(hexToRgb(RIBBON_GROUND)).toEqual([236 / 255, 237 / 255, 239 / 255]);
    for (const ink of [RIBBON_INK_1, RIBBON_INK_2]) {
      const [r, g, b] = hexToRgb(ink);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.12); // grey, slightly cool like the app's greys
    }
    // Darkest possible spot: the darker grey at full ribbon strength over the canvas.
    const ground = hexToRgb(RIBBON_GROUND);
    const [r, g, b] = hexToRgb(RIBBON_INK_1).map((c, i) => ground[i] + (c - ground[i]) * INK_OPACITY);
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const muted = 0.2126 * lin(95 / 255) + 0.7152 * lin(98 / 255) + 0.0722 * lin(107 / 255);
    const ink = 0.2126 * lin(17 / 255) + 0.7152 * lin(17 / 255) + 0.0722 * lin(19 / 255);
    // Even on the darkest ribbon: the black text (#111113) keeps 4.5:1 or more, the muted text (#5F626B) 2:1.
    // The ribbons themselves stay clearly visible: about 2.3:1 against the canvas.
    expect((lum + 0.05) / (ink + 0.05)).toBeGreaterThan(4.5);
    expect((lum + 0.05) / (muted + 0.05)).toBeGreaterThan(2);
    const groundLum = 0.2126 * lin(ground[0]) + 0.7152 * lin(ground[1]) + 0.0722 * lin(ground[2]);
    expect((groundLum + 0.05) / (lum + 0.05)).toBeGreaterThan(2.2);
  });
});
