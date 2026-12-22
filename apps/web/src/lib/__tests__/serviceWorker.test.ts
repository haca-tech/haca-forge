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
    expect(read('../../../public/_headers')).toMatch(/^\/sw\.js\r?\n\s+Cache-Control: no-cache\s*$/);
  });
});
