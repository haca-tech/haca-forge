import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MatrixLoader, MATRIX_LOADER_FPS, matrixLoaderStats } from '../MatrixLoader';

/**
 * Phase PERF: the loader draws at most 24 frames a second, stops when the tab is hidden or it
 * unmounts, and rebuilds its resting-dot layer once per canvas size or pixel-ratio change.
 * jsdom has no canvas, so a counting 2D context and a manual animation clock stand in.
 */

type FakeCtx = { clears: number; arcs: number; images: number } & Record<string, unknown>;
const contexts = new WeakMap<HTMLCanvasElement, FakeCtx>();
function fakeContext(): FakeCtx {
  let fill = '#000000';
  const ctx: FakeCtx = {
    clears: 0,
    arcs: 0,
    images: 0,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    clearRect() {
      ctx.clears += 1;
    },
    drawImage() {
      ctx.images += 1;
    },
    beginPath() {},
    arc() {
      ctx.arcs += 1;
    },
    fill() {},
    fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  Object.defineProperty(ctx, 'fillStyle', {
    get: () => fill,
    // parseColor reads a colour back as #rrggbb
    set: (v: unknown) => {
      if (typeof v === 'string' && v.startsWith('#')) fill = v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v.toLowerCase();
    },
  });
  return ctx;
}

let frames = new Map<number, FrameRequestCallback>();
let nextId = 0;
const cancel = vi.fn((id: number) => {
  frames.delete(id);
});
/** Runs the pending animation frames at time `now`. */
const step = (now: number) =>
  act(() => {
    const due = [...frames.values()];
    frames = new Map();
    due.forEach((cb) => cb(now));
  });
let hidden = false;
let dpr = 2;

beforeEach(() => {
  frames = new Map();
  nextId = 0;
  cancel.mockClear();
  hidden = false;
  dpr = 2;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (test browser)');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, fakeContext());
    return contexts.get(this) as unknown as CanvasRenderingContext2D;
  } as never);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    nextId += 1;
    frames.set(nextId, cb);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', cancel);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => dpr });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (size = 48) => {
  const view = render(<MatrixLoader size={size} />);
  const canvas = view.container.querySelector('canvas') as HTMLCanvasElement;
  return { ...view, canvas, ctx: () => contexts.get(canvas) as FakeCtx };
};

describe('Phase PERF: MatrixLoader', () => {
  it(`draws at most ${MATRIX_LOADER_FPS} frames a second on a 60 Hz screen`, () => {
    const { ctx } = show();
    const first = ctx().clears; // the still frame drawn at once
    for (let i = 1; i <= 60; i += 1) step((i * 1000) / 60);
    const drawn = ctx().clears - first;
    expect(drawn).toBeGreaterThanOrEqual(MATRIX_LOADER_FPS - 1);
    expect(drawn).toBeLessThanOrEqual(MATRIX_LOADER_FPS + 1);
    // On a 120 Hz screen the rate stays the same.
    const before = ctx().clears;
    for (let i = 1; i <= 120; i += 1) step(1000 + (i * 1000) / 120);
    expect(ctx().clears - before).toBeLessThanOrEqual(MATRIX_LOADER_FPS + 1);
  });

  it('stops when the tab is hidden and starts again when it is shown', () => {
    const { ctx } = show();
    for (let i = 1; i <= 10; i += 1) step((i * 1000) / 60);
    expect(frames.size).toBe(1);
    hidden = true;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(cancel).toHaveBeenCalled();
    expect(frames.size).toBe(0);
    const at = ctx().clears;
    for (let i = 11; i <= 40; i += 1) step((i * 1000) / 60);
    expect(ctx().clears).toBe(at);
    hidden = false;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(frames.size).toBe(1);
  });

  it('stops on unmount', () => {
    const { unmount, ctx } = show();
    for (let i = 1; i <= 5; i += 1) step((i * 1000) / 60);
    unmount();
    expect(cancel).toHaveBeenCalled();
    expect(frames.size).toBe(0);
    const at = ctx().clears;
    step(10_000);
    expect(ctx().clears).toBe(at);
  });

  it('builds the resting-dot layer once, again only when the size or pixel ratio changes', () => {
    const start = matrixLoaderStats.layerBuilds;
    const { rerender, canvas } = show(48);
    expect(matrixLoaderStats.layerBuilds - start).toBe(1);
    for (let i = 1; i <= 30; i += 1) step((i * 1000) / 60);
    act(() => {
      window.dispatchEvent(new Event('resize')); // same ratio: nothing to rebuild
    });
    expect(matrixLoaderStats.layerBuilds - start).toBe(1);
    expect(canvas.width).toBe(192); // 48 / 0.5 × 2

    rerender(<MatrixLoader size={64} />);
    expect(matrixLoaderStats.layerBuilds - start).toBe(2);
    expect(canvas.width).toBe(256);

    dpr = 1; // moved to another screen
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(matrixLoaderStats.layerBuilds - start).toBe(3);
    expect(canvas.width).toBe(128);
    for (let i = 31; i <= 60; i += 1) step((i * 1000) / 60);
    expect(matrixLoaderStats.layerBuilds - start).toBe(3);
  });

  it('a frame draws only the lit dots over the resting layer', () => {
    const { ctx } = show();
    const c = ctx();
    // Still frame: at most 15×15 lit discs (the resting ones come from the layer, one drawImage).
    expect(c.arcs).toBeLessThan(15 * 15);
    expect(c.images).toBeGreaterThanOrEqual(1);
  });

  it('reduced motion: one still frame, no loop', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    const { ctx } = show();
    expect(ctx().clears).toBe(1);
    expect(frames.size).toBe(0);
  });
});
