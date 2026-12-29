import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
// @ts-expect-error the Tailwind config is plain JS without types
import tailwindConfig from '../../tailwind.config.js';

/**
 * Phase UI-S (Soft UI): the design tokens in src/index.css (:root) and their Tailwind names
 * hold the agreed target values. Change a value here only together with the design decision.
 */
const CSS = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8').replace(/\r\n/g, '\n');
const ROOT = (() => {
  const m = /^:root\s*\{([\s\S]*?)^\}/m.exec(CSS);
  if (!m) throw new Error(':root block not found in index.css');
  return m[1];
})();

function token(name: string): string {
  const m = new RegExp(`(?:^|\\n)\\s*${name}\\s*:\\s*([^;]+);`).exec(ROOT);
  if (!m) throw new Error(`${name} not found in :root`);
  return m[1].trim().replace(/\s+/g, ' ').toLowerCase();
}

const hexToTriplet = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

describe('Soft UI tokens', () => {
  it('surfaces and text use the target colours', () => {
    const rgb: Record<string, string> = {
      '--ui-canvas-rgb': '#ECEDEF',
      '--ui-card-rgb': '#FFFFFF',
      '--ui-inset-rgb': '#F3F4F6',
      '--ui-card-hover-rgb': '#F7F7F8',
      '--ui-ink-rgb': '#111113',
      '--ui-text-rgb': '#111113',
      '--ui-muted-rgb': '#5F626B',
      '--ui-accent-rgb': '#D9F46B',
      '--ui-accent-ink-rgb': '#111113',
      '--ui-rail-rgb': '#111113',
      '--ui-rail-icon-rgb': '#A1A1AA',
    };
    for (const [name, hex] of Object.entries(rgb)) expect(token(name), name).toBe(hexToTriplet(hex));
    expect(token('--ui-panel')).toBe('#ffffff');
    expect(token('--shell-surface')).toBe('#ffffff');
  });

  it('card borders are rgba(17,17,19,0.06); input borders are #8B8C91', () => {
    for (const name of ['--ui-line', '--ui-panel-border', '--shell-surface-border']) {
      expect(token(name), name).toBe('rgba(17, 17, 19, 0.06)');
    }
    expect(token('--ui-line-strong')).toBe('#8b8c91');
    // White controls on a white card (secondary buttons, header pills, chips) need a stroke you can see.
    expect(token('--ui-line-mid')).toBe('rgba(17, 17, 19, 0.12)');
  });

  it('radii: card/panel 20, inner 14, control 12, pill', () => {
    expect(token('--ui-radius-panel')).toBe('20px');
    expect(token('--ui-radius-card')).toBe('20px');
    expect(token('--ui-radius-inner')).toBe('14px');
    expect(token('--ui-radius-control')).toBe('12px');
    expect(parseInt(token('--ui-radius-pill'), 10)).toBeGreaterThanOrEqual(999);
  });

  it('shadows: card and raised', () => {
    expect(token('--ui-shadow-card')).toBe('0 1px 2px rgba(16, 17, 20, 0.04), 0 8px 24px rgba(16, 17, 20, 0.06)');
    expect(token('--ui-shadow-raised')).toBe('0 16px 40px rgba(16, 17, 20, 0.12)');
    expect(token('--ui-shadow-panel')).toBe('var(--ui-shadow-card)');
    expect(token('--ui-shadow-modal')).toBe('var(--ui-shadow-raised)');
  });

  it('Tailwind names point at the tokens', () => {
    const ext = (tailwindConfig as { theme: { extend: Record<string, Record<string, unknown>> } }).theme.extend;
    expect(ext.borderRadius).toMatchObject({
      card: 'var(--ui-radius-card)',
      'ui-panel': 'var(--ui-radius-panel)',
      'ui-card': 'var(--ui-radius-card)',
      'ui-inner': 'var(--ui-radius-inner)',
      'ui-control': 'var(--ui-radius-control)',
      'ui-pill': 'var(--ui-radius-pill)',
    });
    expect(ext.boxShadow).toMatchObject({
      'ui-card': 'var(--ui-shadow-card)',
      'ui-raised': 'var(--ui-shadow-raised)',
    });
    const ui = (ext.colors as Record<string, Record<string, string>>).ui;
    for (const k of ['canvas', 'card', 'card-hover', 'inset', 'ink', 'muted', 'accent', 'accent-ink', 'rail', 'rail-icon']) {
      expect(ui[k], k).toBe(`rgb(var(--ui-${k}-rgb) / <alpha-value>)`);
    }
    expect(ui['line-strong']).toBe('var(--ui-line-strong)');
    expect(ui['line-mid']).toBe('var(--ui-line-mid)');
  });

  it('meets the contrast floor: text 4.5:1, input borders 3:1', () => {
    const lum = (hex: string) => {
      const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    for (const bg of ['#FFFFFF', '#F3F4F6', '#F7F7F8', '#ECEDEF']) {
      expect(ratio('#111113', bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio('#5F626B', bg)).toBeGreaterThanOrEqual(4.5);
    }
    for (const bg of ['#FFFFFF', '#F3F4F6', '#F7F7F8']) expect(ratio('#8B8C91', bg)).toBeGreaterThanOrEqual(3);
    expect(ratio('#A1A1AA', '#111113')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#111113', '#D9F46B')).toBeGreaterThanOrEqual(4.5);
  });
});
