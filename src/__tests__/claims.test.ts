// 数と文の決まり：線は先に決めて固定。判定は 成り立つ／成り立たない／決められない
import { describe, expect, it } from 'vitest';
import { lastShift, RUN_MIN, tooSmall } from '../lib/claims';
import { cmpLines } from '../lib/cmplist';
import type { Cell } from '../lib/agg';

const c = (q: number, a: number): Cell => [q, a, 0, 0] as Cell;
describe('数と文の決まり', () => {
  it('「続けて」は3回から', () => expect(RUN_MIN).toBe(3));
  it('少なすぎる行（どちらかで5点未満・全体の0.5%未満）は決められない。片方に無い行は別扱い', () => {
    const t = c(1000, 100000);
    expect(tooSmall(c(4, 1000), c(10, 1000), t, t)).toBe(true);
    expect(tooSmall(c(10, 400), c(10, 1000), t, t)).toBe(true);
    expect(tooSmall(c(10, 1000), c(10, 1000), t, t)).toBe(false);
    expect(tooSmall(undefined, c(10, 1000), t, t)).toBe(false);
  });
  it('少なすぎる行は段階を付けず、率の並びでは最後（額の並びには残る）', () => {
    const t = c(1000, 100000);
    const cur = new Map([[1, c(10, 7800)], [2, c(50, 13000)]]), base = new Map([[1, c(1, 200)], [2, c(50, 10000)]]);
    const r = cmpLines(cur, base, 'a', 'rup', [t, t]);
    expect(r.map((x) => [x.id, x.small, x.band])).toEqual([[2, false, 'up'], [1, true, null]]);
    expect(cmpLines(cur, base, 'a', 'up', [t, t]).map((x) => x.id)).toEqual([1, 2]);
  });
  it('最後に売れた時台：2時間以上で両側に店×日が3以上なら動いた、差が小さければ「差は線未満」、足りなければ決められない', () => {
    expect(lastShift(-3, 5, 5)).toBe('yes');
    expect(lastShift(-1, 5, 5)).toBe('no');
    expect(lastShift(-3, 2, 5)).toBe('na');
  });
});
