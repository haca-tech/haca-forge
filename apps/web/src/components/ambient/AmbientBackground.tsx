import React, { Suspense, lazy } from 'react';
import { RIBBON_GROUND } from './RibbonGlowBackground';

// The animation lives in its own chunk, so pages without the background never download it.
const RibbonGlowBackground = lazy(() => import('./RibbonGlowBackground'));

/**
 * The animated ribbon background behind the Dashboard and My Work: a fixed layer in the app's canvas
 * colour under the page content, with grey ribbons (components/ambient/RibbonGlowBackground). Decorative only:
 * hidden from screen readers, never takes a click or a tab stop. Without WebGL2 (and in test
 * DOMs) it is the plain canvas colour.
 */
export const AmbientBackground: React.FC = () => (
  <div
    aria-hidden="true"
    data-testid="ambient-background"
    className="fixed inset-0 -z-10 pointer-events-none"
    style={{ background: RIBBON_GROUND }}
  >
    {typeof WebGL2RenderingContext !== 'undefined' && (
      <Suspense fallback={null}>
        <RibbonGlowBackground />
      </Suspense>
    )}
  </div>
);
