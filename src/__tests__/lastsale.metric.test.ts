// 表の指標「最終販売」のまとめ方
// 確かめる対象：日ごとに店のうち遅いほう → 複数日は日の中央値（下側）。店全体と同じ店・日で比べて2時間以上早いと e
// 想定する故障：全店の日を合計・平均してしまう／合計の列が期間の最大（いつも遅い時刻）になる／行に売上の無い日の店全体まで比べに入れて「早」が付く
import { describe, expect, it } from 'vitest';
import { lastOf, fillLast } from '../lib/lastsale';
import { SD } from '../lib/compare';
import { initialView } from '../state/store';
import type { TableData, Cell } from '../lib/agg';

const sd = (s: number, d: number) => s * SD + d;
describe('最終販売のまとめ方', () => {
  it('日ごとに店のうち遅いほう、複数日は日の中央値（下側）', () => {
    expect(lastOf(new Map([[sd(0, 1), 18], [sd(1, 1), 20]]))).toBe(20);
    expect(lastOf(new Map([[sd(0, 1), 18], [sd(0, 2), 12], [sd(0, 3), 20], [sd(0, 4), 21]]))).toBe(18);
    expect(lastOf(new Map())).toBeNull();
  });
  it('表のマス：日別の列・合計・店全体より2時間以上早い印。行に売上の無い日は比べない', () => {
    const c = (): Cell => [1, 1, 0, 0] as Cell;
    const r = { id: 5, t: c(), c: new Map([[1, c()], [2, c()]]), ex: null };
    const t: TableData = { level: 3, rows: [r], tot: c(), totCol: new Map([[1, c()], [2, c()], [3, c()]]), colKeys: [1, 2, 3] };
    const v = { ...initialView, metric: 'l' as const, axis: 'date' as const };
    // 行は 1日目 12時台、2日目 19時台に売れた（3日目は売れていない）。店全体は 20・20・9
    fillLast(v, t, [{ id: 5, sd: sd(0, 1), hx: 12, ha: 12 }, { id: 5, sd: sd(0, 2), hx: 19, ha: 19 }], [{ sd: sd(0, 1), h: 20 }, { sd: sd(0, 2), h: 20 }, { sd: sd(0, 3), h: 9 }]);
    expect([r.c.get(1)!.l, r.c.get(1)!.e]).toEqual([12, true]);
    expect([r.c.get(2)!.l, r.c.get(2)!.e]).toEqual([19, false]);
    // 合計は 12 と 19 の中央値（下側）＝12、店全体も同じ2日の 20 → 早い
    expect([r.t.l, r.t.e]).toEqual([12, true]);
  });
});
