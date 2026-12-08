// 比べた結果の一覧：対比の5段階（120・105・95・80%）と、並び（差の大きい順 → A だけ → B だけ）
import { describe, expect, it } from 'vitest';
import { bandOf, cmpLines } from '../lib/cmplist';
import type { Cell } from '../lib/agg';

const c = (a: number): Cell => [1, a, 0, 0] as Cell;
describe('対比の5段階', () => {
  it('境目は 120・105・95・80%', () => {
    expect([0.2, 0.19, 0.05, 0.0, -0.05, -0.06, -0.2, -0.21].map(bandOf)).toEqual(['up', 'up2', 'up2', 'flat', 'flat', 'dn2', 'dn2', 'dn']);
    expect(bandOf(null)).toBeNull();
  });
  it('並びは動いた額の大きい順（伸びも落ちも）。片方にしかない行は最後（A だけ → B だけ）', () => {
    const cur = new Map([[1, c(150)], [2, c(30)], [3, c(50)]]), base = new Map([[1, c(100)], [2, c(100)], [4, c(30)]]);
    const l = cmpLines(cur, base, 'a');
    expect(l.map((x) => [x.id, x.only, x.band])).toEqual([[2, null, 'dn'], [1, null, 'up'], [3, 'a', null], [4, 'b', null]]);
    expect(l[0].v.diff.v).toBe(-70);
  });
  it('トップ・ワースト：伸びた額・落ちた額・伸び率・落ち率で並べ替える', () => {
    const cur = new Map([[1, c(150)], [2, c(30)], [3, c(12)]]), base = new Map([[1, c(100)], [2, c(100)], [3, c(5)]]);
    expect(cmpLines(cur, base, 'a', 'up').map((x) => x.id)).toEqual([1, 3, 2]);
    expect(cmpLines(cur, base, 'a', 'dn').map((x) => x.id)).toEqual([2, 3, 1]);
    expect(cmpLines(cur, base, 'a', 'rup').map((x) => x.id)).toEqual([3, 1, 2]);
    expect(cmpLines(cur, base, 'a', 'rdn').map((x) => x.id)).toEqual([2, 1, 3]);
  });
});
