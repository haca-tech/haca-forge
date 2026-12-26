// Brand icons (Tile H): the <head> icon links, the web app manifest, and the files they point at.
// Sizes come from the files themselves (PNG IHDR, ICO directory), so a wrong export fails here.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '@mmp/shared';

const web = path.resolve(__dirname, '../..');
const repo = path.resolve(web, '../..');
const pub = path.join(web, 'public');
const html = readFileSync(path.join(web, 'index.html'), 'utf8');

/** Public file for a URL path, without the ?v= cache-busting query. */
const publicFile = (url: string) => path.join(pub, url.split('?')[0]);

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (file: string) => {
  const b = readFileSync(file);
  expect(b.readUInt32BE(0)).toBe(0x89504e47);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

const EXPECTED_LINKS = [
  '<link rel="icon" href="/favicon.ico?v=2" sizes="48x48">',
  '<link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml">',
  '<link rel="icon" href="/favicon-32.png?v=2" sizes="32x32" type="image/png">',
  '<link rel="icon" href="/favicon-16.png?v=2" sizes="16x16" type="image/png">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=2">',
  '<link rel="manifest" href="/site.webmanifest?v=3">',
];

describe('index.html icon links', () => {
  const links = html.match(/<link\b[^>]*>/g) ?? [];
  const iconLinks = links.filter((l) => /rel="[^"]*(icon|manifest)[^"]*"/i.test(l));

  it('are exactly the six brand links, in order, and no others', () => {
    expect(iconLinks).toEqual(EXPECTED_LINKS);
  });

  it('every link points at a file in public/ and carries ?v= (icons v2, the manifest v3)', () => {
    for (const link of iconLinks) {
      const href = link.match(/href="([^"]+)"/)![1];
      expect(href).toMatch(/rel="manifest"/.test(link) ? /\?v=3$/ : /\?v=2$/);
      expect(existsSync(publicFile(href)), href).toBe(true);
    }
  });

  it('the installed app is named Team-Space on Windows and iOS', () => {
    expect(BRAND.appName).toBe('Team-Space');
    expect(html).toContain('<meta name="application-name" content="Team-Space" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Team-Space" />');
  });

  it('keeps the title, description, viewport and PWA meta', () => {
    expect(html).toContain(`<title>${BRAND.fullName}</title>`);
    expect(html).toMatch(/<meta name="description" content="[^"]+"/);
    expect(html).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
    for (const name of ['application-name', 'apple-mobile-web-app-title', 'mobile-web-app-capable', 'apple-mobile-web-app-capable', 'theme-color']) {
      expect(html).toContain(`<meta name="${name}"`);
    }
  });
});

describe('site.webmanifest', () => {
  const manifest = JSON.parse(readFileSync(path.join(pub, 'site.webmanifest'), 'utf8'));
  const icons: { src: string; sizes: string; type: string; purpose: string }[] = manifest.icons;

  it('is valid JSON with the app name, start URL and standalone display', () => {
    // The installed app's name: Chrome / Edge read "name", Android's home screen "short_name".
    expect(manifest.name).toBe('Team-Space');
    expect(manifest.short_name).toBe('Team-Space');
    expect(manifest.name).toBe(BRAND.appName);
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
  });

  it('has 192 and 512 (any) and 512 maskable PNGs', () => {
    const has = (sizes: string, purpose: string) => icons.some((i) => i.type === 'image/png' && i.sizes === sizes && i.purpose === purpose);
    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
  });

  it('every icon src exists, carries ?v=2, and its sizes match the real PNG', () => {
    for (const icon of icons) {
      expect(icon.src).toMatch(/\?v=2$/);
      const file = publicFile(icon.src);
      expect(existsSync(file), icon.src).toBe(true);
      if (icon.type === 'image/png') {
        const { w, h } = pngSize(file);
        expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
      } else {
        expect(icon.sizes).toBe('any');
      }
    }
  });
});

describe('brand files', () => {
  it('favicons and the Apple touch icon have the expected pixel sizes', () => {
    expect(pngSize(path.join(pub, 'favicon-16.png'))).toEqual({ w: 16, h: 16 });
    expect(pngSize(path.join(pub, 'favicon-32.png'))).toEqual({ w: 32, h: 32 });
    expect(pngSize(path.join(pub, 'apple-touch-icon.png'))).toEqual({ w: 180, h: 180 });
  });

  it('favicon.ico holds 16, 32 and 48 px images', () => {
    const b = readFileSync(path.join(pub, 'favicon.ico'));
    expect(b.readUInt16LE(2)).toBe(1); // type 1 = icon
    const sizes = Array.from({ length: b.readUInt16LE(4) }, (_, i) => b[6 + i * 16] || 256);
    expect(sizes.sort((a, z) => a - z)).toEqual([16, 32, 48]);
  });

  it('every BRAND path exists in public/, and lockupAspect matches the lockup file', () => {
    for (const key of ['mark', 'markInverted', 'lockup', 'lockupWhite', 'logo', 'logoWhite'] as const) {
      expect(existsSync(publicFile(BRAND[key])), key).toBe(true);
    }
    const { w, h } = pngSize(publicFile(BRAND.lockup));
    expect(BRAND.lockupAspect).toBeCloseTo(w / h, 6);
    expect(pngSize(publicFile(BRAND.lockupWhite))).toEqual({ w, h });
  });

  it('the old brand files are gone and nothing in the code points at them', () => {
    const OLD = ['haca-icon-original.png', 'haca-logo-original.png', 'haca-logo-white.png', 'haca-logo.png', 'haca-teamspace-compact.png'];
    for (const name of OLD) {
      expect(existsSync(path.join(pub, name)), name).toBe(false);
      expect(existsSync(path.join(pub, 'brand', name)), name).toBe(false);
    }
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = path.join(dir, f);
        if (f === 'node_modules' || f === 'dist') return [];
        return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?|mjs|html|css|json|webmanifest)$/.test(f) ? [p] : [];
      });
    const files = [...walk(path.join(web, 'src')), ...walk(path.join(repo, 'apps/api/src')), ...walk(path.join(repo, 'packages/shared/src')), path.join(web, 'index.html')];
    const self = path.resolve(__filename);
    for (const file of files) {
      if (path.resolve(file) === self) continue;
      const text = readFileSync(file, 'utf8');
      for (const name of OLD) expect(text.includes(name), `${path.relative(repo, file)} mentions ${name}`).toBe(false);
    }
  });
});
