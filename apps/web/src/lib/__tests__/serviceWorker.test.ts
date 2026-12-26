// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('public/sw.js', () => {
  it('passes requests through: never caches, never answers /api/ or /socket.io/ itself', () => {
    const sw = read('../../../public/sw.js');
    const code = sw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/caches\.(put|add|addAll|match|open)\b|cache\.put/);
    expect(code).not.toMatch(/respondWith/);
    // /api and /socket.io return before anything else, and other origins too.
    expect(code).toMatch(/\^\\\/\(api\|socket\\\.io\|auth\|uploads\)/);
    expect(code).toMatch(/url\.origin !== self\.location\.origin\) return/);
  });
});

/** Cloudflare Pages rules: a path line, then indented headers; blank lines between rules. */
function headerRules(text: string) {
  const rules = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) current?.push(line.trim());
    else rules.set(line.trim(), (current = []));
  }
  return rules;
}

describe('public/_headers', () => {
  const rules = headerRules(read('../../../public/_headers'));
  it('/sw.js stays no-cache', () => {
    expect(rules.get('/sw.js')).toEqual(['Cache-Control: no-cache']);
  });
  it('Phase PERF: hashed build files under /assets/ are cached for a year, immutable', () => {
    expect(rules.get('/assets/*')).toEqual(['Cache-Control: public, max-age=31536000, immutable']);
  });
  it('nothing else is cached: no rule for /, index.html, the manifest or the icons', () => {
    expect([...rules.keys()].sort()).toEqual(['/assets/*', '/sw.js']);
    for (const path of ['/', '/*', '/index.html', '/site.webmanifest', '/favicon.svg']) expect(rules.has(path)).toBe(false);
  });
});
