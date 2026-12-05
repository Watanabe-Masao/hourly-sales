import { describe, it, expect } from 'vitest';
import type { Dataset } from '../data/importer';
import { compareDates, ratio } from '../lib/compare';

// 2025-12-01 から 40日分（途中 12/25 は休みでデータなし）
const dates = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2025, 11, 1 + i)).toISOString().slice(0, 10)).filter((y) => y !== '2025-12-25').map((ymd) => ({ ymd, label: ymd }));
const ds = { dates } as unknown as Dataset;
const at = (ymd: string) => dates.findIndex((d) => d.ymd === ymd);

describe('比べる期間', () => {
  it('前の期間：暦の日数だけ前へずらす（休みの日は抜ける）', () => {
    const p = [at('2025-12-29'), at('2025-12-30'), at('2025-12-31'), at('2026-01-01')];
    const r = compareDates(ds, p, 'prev');
    expect(r.dates.map((i) => dates[i].ymd)).toEqual(['2025-12-26', '2025-12-27', '2025-12-28']); // 12/25 はない
    expect(r.want).toBe(4);
  });
  it('前週：同じ曜日の7日前。データより前なら比べられない', () => {
    expect(compareDates(ds, [at('2025-12-08')], 'wk').dates.map((i) => dates[i].ymd)).toEqual(['2025-12-01']);
    expect(compareDates(ds, [at('2025-12-03')], 'wk').dates).toEqual([]);
  });
  it('比は基準が0やないときは出さない', () => {
    expect(ratio(110, 100)).toBeCloseTo(1.1);
    expect(ratio(5, 0)).toBeNull();
    expect(ratio(5, undefined)).toBeNull();
  });
});
