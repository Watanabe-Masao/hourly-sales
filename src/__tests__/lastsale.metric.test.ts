// 表の指標「最終販売」のまとめ方
// 確かめる対象：店×日の最終販売の中央値（下側）。店×日を同じ重さで数える（統計の段階で変更。前は日ごとの遅い店の中央値）
// 想定する故障：全店の日を合計・平均してしまう／合計の列が期間の最大（いつも遅い時刻）になる
import { describe, expect, it } from 'vitest';
import { lastOf, fillLast } from '../lib/lastsale';
import { SD } from '../lib/compare';
import { initialView } from '../state/store';
import type { TableData, Cell } from '../lib/agg';

const sd = (s: number, d: number) => s * SD + d;
describe('最終販売のまとめ方', () => {
  it('店×日の中央値（下側）', () => {
    expect(lastOf(new Map([[sd(0, 1), 18], [sd(1, 1), 20]]))).toBe(18);
    expect(lastOf(new Map([[sd(0, 1), 18], [sd(0, 2), 12], [sd(0, 3), 20], [sd(0, 4), 21]]))).toBe(18);
    expect(lastOf(new Map())).toBeNull();
  });
  it('表のマス：日別の列はその日、合計は店×日の中央値（判定はしない）', () => {
    const c = (): Cell => [1, 1, 0, 0] as Cell;
    const r = { id: 5, t: c(), c: new Map([[1, c()], [2, c()]]), ex: null };
    const t: TableData = { level: 3, rows: [r], tot: c(), totCol: new Map([[1, c()], [2, c()]]), colKeys: [1, 2] };
    const v = { ...initialView, metric: 'l' as const, axis: 'date' as const };
    // 合計行は、SQL が返す合計（id ＝ −1）から入れる（行の最大では求めない）
    fillLast(v, t, [{ id: 5, sd: sd(0, 1), hx: 12, ha: 12 }, { id: 5, sd: sd(0, 2), hx: 19, ha: 19 }, { id: -1, sd: sd(0, 1), hx: 12, ha: null }, { id: -1, sd: sd(0, 2), hx: 19, ha: null }]);
    expect([r.c.get(1)!.l, r.c.get(2)!.l, r.t.l, t.tot.l]).toEqual([12, 19, 12, 12]);
  });
});
