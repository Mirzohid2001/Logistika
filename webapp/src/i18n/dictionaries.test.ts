/**
 * Guards the Uzbek translation: every Russian string passed to t()/tMap() in the
 * source must have an Uzbek entry, and the dictionaries must not disagree.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const UZ_DIR = join(__dirname, 'uz');

const ENTRY = /^\s*(['"])((?:\\.|(?!\1).)*)\1\s*:\s*(['"])((?:\\.|(?!\3).)*)\3/gm;
const T_CALL = /\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g;
const TMAP = /tMap\(\{([^{}]*)\}\)/g;
const TMAP_VALUE = /:\s*(['"])((?:\\.|(?!\1).)*)\1/g;

const unescape = (s: string) => s.replace(/\\(['"\\])/g, '$1');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'i18n' || name === 'test' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function dictionaries() {
  return readdirSync(UZ_DIR).map((file) => {
    const entries = new Map<string, string>();
    for (const m of readFileSync(join(UZ_DIR, file), 'utf8').matchAll(ENTRY)) entries.set(unescape(m[2]), unescape(m[4]));
    return { file, entries };
  });
}

describe('Uzbek dictionaries', () => {
  const dicts = dictionaries();
  const merged = new Map<string, string>();
  for (const d of dicts) for (const [k, v] of d.entries) merged.set(k, v);

  it('translate every string used in the code', () => {
    const used = new Set<string>();
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(T_CALL)) used.add(unescape(m[2]));
      for (const block of text.matchAll(TMAP)) for (const v of block[1].matchAll(TMAP_VALUE)) used.add(unescape(v[2]));
    }
    const missing = [...used].filter((key) => !merged.has(key));
    expect(missing).toEqual([]);
    expect(used.size).toBeGreaterThan(500);
  });

  it('do not give the same key different translations', () => {
    const seen = new Map<string, { file: string; value: string }>();
    const conflicts: string[] = [];
    for (const d of dicts) {
      for (const [key, value] of d.entries) {
        const prev = seen.get(key);
        if (prev && prev.value !== value) conflicts.push(`${key}: ${prev.file}="${prev.value}" vs ${d.file}="${value}"`);
        seen.set(key, { file: d.file, value });
      }
    }
    expect(conflicts).toEqual([]);
  });

  it('keep placeholders intact', () => {
    const broken = [...merged].filter(([ru, uz]) => {
      const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
      return names(ru) !== names(uz);
    });
    expect(broken).toEqual([]);
  });
});
