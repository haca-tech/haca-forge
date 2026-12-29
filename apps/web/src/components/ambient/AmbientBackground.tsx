import React, { Suspense, lazy } from 'react';
import { RIBBON_GROUND } from './RibbonGlowBackground';
import { LightStreaks } from '../auth/LightStreaks';

// The ribbon animation lives in its own chunk, so it is never downloaded while the flag is off.
const RibbonGlowBackground = lazy(() => import('./RibbonGlowBackground'));

/**
 * Phase UI-S: the old grey ribbon is off by default. Set to true to bring it back
 * (it then replaces the light streaks below).
 */
export const AMBIENT_BACKGROUND_ENABLED = false;

/**
 * The sign-in page's light streaks, with the same settings, so every page shares that background.
 * #131210 is the inverse of --ui-canvas (#ECEDEF): after the invert filter (`.auth-streaks` in
 * index.css) the field is the app canvas, and the streaks stay faint (low brightness, 55% opacity).
 */
export const AppStreaks: React.FC = () => (
  <>
    <LightStreaks
      className="auth-streaks !absolute inset-0 opacity-[0.55]"
      background="#131210"
      tint="#9DB8E6"
      brightness={45}
      hover={50}
    />
    {/* Softens the middle, as on the sign-in page. */}
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(221,226,235,0.55),rgba(221,226,235,0)_70%)]" />
  </>
);

/**
 * The background layer behind every signed-in page: a fixed layer under the page content on the
 * app canvas (--ui-canvas), holding the sign-in page's light streaks (or the old ribbon when
 * AMBIENT_BACKGROUND_ENABLED is on). Decorative only: hidden from screen readers, never takes a
 * click or a tab stop. Without WebGL (and in test DOMs) it is the plain canvas colour; with
 * reduced motion it is one still frame.
 */
export const AmbientBackground: React.FC<{ enabled?: boolean }> = ({ enabled = AMBIENT_BACKGROUND_ENABLED }) => (
  <div
    aria-hidden="true"
    data-testid="ambient-background"
    data-ribbon={enabled ? 'on' : 'off'}
    className="fixed inset-0 -z-10 pointer-events-none overflow-hidden"
    style={{ background: enabled ? RIBBON_GROUND : 'var(--ui-canvas)' }}
  >
    {enabled ? (
      typeof WebGL2RenderingContext !== 'undefined' && (
        <Suspense fallback={null}>
          <RibbonGlowBackground />
        </Suspense>
      )
    ) : (
      <AppStreaks />
    )}
  </div>
);
