// Rebrand guard (Phase RB): no old product name ("Forge", "Media Manager", "HACA Marketing OS") in the
// source of apps/ and packages/. Tests, snapshots, fixtures, build output and images are not scanned.
// "forged" (security tests) and the job role "Social Media Manager" are not brand names.
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCAN = ['apps', 'packages'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'test', '__tests__', '__snapshots__', 'fixtures', '.vite']);
const TEXT = /\.(js|mjs|cjs|ts|tsx|jsx|json|html|css|md|svg|webmanifest|ya?ml|example)$/i;
const OLD_NAMES = [/forge(?!d)/i, /(?<!social )media manager/i, /haca marketing os/i];

/**
 * Category F identifiers that may keep the old name (logins, hosts, storage names). Empty today: none of
 * them is in the scanned source. Add an exact string here only with a reason.
 */
const ALLOWED = [];

function sourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) sourceFiles(full, out);
    } else if (TEXT.test(entry.name) && !/\.test\.[jt]sx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Rebrand guard', () => {
  it('no old product name in apps/ and packages/ source', () => {
    const hits = [];
    const files = SCAN.flatMap((top) => sourceFiles(path.join(ROOT, top)));
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((f) => f.endsWith(path.join('web', 'index.html')))).toBe(true);
    {
      for (const file of files) {
        fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
          const clean = ALLOWED.reduce((text, allowed) => text.split(allowed).join(''), line);
          if (OLD_NAMES.some((re) => re.test(clean))) hits.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim().slice(0, 120)}`);
        });
      }
    }
    expect(hits).toEqual([]);
  });
});
