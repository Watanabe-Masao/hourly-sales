// 売上・点数・値引に調査の型を当てたもの：売れ方の型・値引の出来事・日の状態
import { describe, expect, it } from 'vitest';
import { discEvent, shapeOfDay, shapes } from '../lib/profiles';

const H = Array.from({ length: 13 }, (_, i) => 8 + i); // 8〜20時台
describe('売れ方の型（持続型）', () => {
  it('1日の型：時台の4分の3以上で長く続く、3時間以内は短く固まる、間が空かなければ続く、空けばとびとび', () => {
    expect(shapeOfDay(H.slice(0, 10), 13)).toBe('long');
    expect(shapeOfDay([10, 11, 12], 13)).toBe('short');
    expect(shapeOfDay([9, 10, 11, 12, 13], 13)).toBe('cont');
    expect(shapeOfDay([9, 11, 14, 17], 13)).toBe('gap');
  });
  it('同じ型の日が75%以上・5日以上なら型を出す。日によって違えば決められない（null）', () => {
    const day = (k: number, sd: number, hs: number[]) => hs.map((h) => ({ k, sd, h, q: 2 }));
    const rows = [...[1, 2, 3, 4, 5].flatMap((d) => day(1, d, [10, 11, 12])), ...[1, 2, 3].flatMap((d) => day(2, d, [10, 11, 12])), ...[4, 5, 6].flatMap((d) => day(2, d, [9, 12, 15, 18]))];
    const m = new Map(shapes(rows, H).map((x) => [x.id, x]));
    expect(m.get(1)!.shape).toBe('short');
    expect(m.get(2)!.shape).toBeNull();
    expect(m.get(1)!.hourShare[H.indexOf(10)]).toBe(1);
  });
});
describe('値引の出来事', () => {
  it('始まり・山・終わりと、売上の山から何時間後か', () => {
    const disc = H.map((h) => (h >= 18 ? (h === 20 ? 30 : 10) : h === 9 ? 1 : 0)), sales = H.map((h) => (h === 11 ? 100 : 50));
    expect(discEvent(H, disc, sales)).toEqual({ first: 9, peak: 20, last: 20, hours: 4, salesPeak: 11, lag: 9 });
    expect(discEvent(H, H.map(() => 0), sales)).toBeNull();
  });
});
