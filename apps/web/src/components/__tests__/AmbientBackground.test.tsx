import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from '../Layout';
import { AmbientBackground } from '../ambient/AmbientBackground';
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
  it('shows on the Dashboard and My Work only', () => {
    for (const path of ['/dashboard', '/my-work']) {
      const { unmount } = renderAt(path);
      expect(screen.getByTestId('ambient-background')).toBeInTheDocument();
      unmount();
    }
    for (const path of ['/work', '/calendar', '/team', '/settings', '/reports']) {
      const { unmount } = renderAt(path);
      expect(screen.queryByTestId('ambient-background')).toBeNull();
      unmount();
    }
  });

  it('is decorative: fixed behind the content, hidden from screen readers, never takes a click', () => {
    render(<AmbientBackground />);
    const layer = screen.getByTestId('ambient-background');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer).toHaveClass('fixed', 'inset-0', '-z-10', 'pointer-events-none');
    expect(layer).toHaveStyle({ background: RIBBON_GROUND });
    // No WebGL2 in the test DOM: plain canvas colour, no <canvas>.
    expect(layer.querySelector('canvas')).toBeNull();
  });

  it('sits on the app canvas colour with grey ribbons, light enough to keep text readable', () => {
    // Same ground as every other page (--ui-canvas), so the frosted sidebar and header stand out.
    expect(hexToRgb(RIBBON_GROUND)).toEqual([221 / 255, 226 / 255, 235 / 255]);
    for (const ink of [RIBBON_INK_1, RIBBON_INK_2]) {
      const [r, g, b] = hexToRgb(ink);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.12); // grey, slightly cool like the app's greys
    }
    // Darkest possible spot: the darker grey at full ribbon strength over the canvas.
    const ground = hexToRgb(RIBBON_GROUND);
    const [r, g, b] = hexToRgb(RIBBON_INK_1).map((c, i) => ground[i] + (c - ground[i]) * INK_OPACITY);
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const muted = 0.2126 * lin(88 / 255) + 0.7152 * lin(97 / 255) + 0.0722 * lin(112 / 255);
    const ink = 0.2126 * lin(11 / 255) + 0.7152 * lin(11 / 255) + 0.0722 * lin(13 / 255);
    // Even on the darkest ribbon: the black text (#0B0B0D) keeps 4.5:1 or more, the muted text (#586170) 2:1.
    // The ribbons themselves stay clearly visible: about 2.3:1 against the canvas.
    expect((lum + 0.05) / (ink + 0.05)).toBeGreaterThan(4.5);
    expect((lum + 0.05) / (muted + 0.05)).toBeGreaterThan(2);
    const groundLum = 0.2126 * lin(ground[0]) + 0.7152 * lin(ground[1]) + 0.0722 * lin(ground[2]);
    expect((groundLum + 0.05) / (lum + 0.05)).toBeGreaterThan(2.2);
  });
});
