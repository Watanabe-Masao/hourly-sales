// 並べ方（日・週・月。CA04）：月曜はじまりの週、日数の足りないまとまりは「一部」
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { buckets } from '../lib/grain';

// 2025-12-24（水）〜 2026-01-11（日）の19日
const recs: Rec[] = [];
for (let i = 0; i < 19; i++) {
  const t = new Date(Date.UTC(2025, 11, 24 + i)), ymd = t.toISOString().slice(0, 10);
  recs.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 100, d: 0 }] });
}
const ds = buildDataset(recs, ['t.csv']);
const all = ds.dates.map((_, i) => i);

describe('まとまり', () => {
  it('週は月曜はじまり。端の週は一部', () => {
    const w = buckets(ds, all, 'w');
    expect(w.map((b) => [b.label, b.dates.length, b.partial])).toEqual([
      ['12/22〜12/28', 5, true], ['12/29〜1/4', 7, false], ['1/5〜1/11', 7, false],
    ]);
  });
  it('月は暦の日数に足りなければ一部', () => {
    const m = buckets(ds, all, 'm');
    expect(m.map((b) => [b.label, b.dates.length, b.span, b.partial])).toEqual([['12月', 8, 31, true], ['1月', 11, 31, true]]);
  });
  it('日はそのまま。どの並べ方でも、日はちょうど1回ずつ入る', () => {
    expect(buckets(ds, all, 'd')).toHaveLength(19);
    for (const g of ['d', 'w', 'm'] as const) expect(buckets(ds, all, g).flatMap((b) => b.dates).sort((a, b) => a - b)).toEqual(all);
  });
  it('とびとびの日も、その日だけで分ける', () => {
    expect(buckets(ds, [0, 7, 14], 'w').map((b) => b.dates)).toEqual([[0], [7], [14]]);
  });
});
