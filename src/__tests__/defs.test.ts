// 指標の定義書（docs/metrics.md）が、metrics.ts の DEFS と同じかを確かめる。npm run defs で作り直す
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFS, renderDefs } from '../lib/metrics';

const path = new URL('../../docs/metrics.md', import.meta.url);

describe('指標の定義書', () => {
  it('docs/metrics.md は DEFS から作ったものと同じ', () => {
    if (process.env.UPDATE_DEFS) writeFileSync(path, renderDefs());
    expect(readFileSync(path, 'utf-8')).toBe(renderDefs());
  });
  it('どの指標も、式・足し合わせ・0・マイナス・丸めを書いている', () => {
    for (const d of DEFS) for (const k of ['formula', 'sum', 'zero', 'minus', 'round'] as const) expect(d[k], `${d.id}.${k}`).toBeTruthy();
    expect(new Set(DEFS.map((d) => d.id)).size).toBe(DEFS.length);
  });
});
