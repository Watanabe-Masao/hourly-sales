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

import { comparePairs, SD } from '../lib/compare';
import { sortRows, type TableRow } from '../lib/agg';
import { initialView } from '../state/store';

describe('比べる組（同じ店で両方の日がそろった分だけ）', () => {
  // 7日分。店0は毎日、店1は前週の日（0日目）が無い
  const dates = Array.from({ length: 8 }, (_, i) => ({ ymd: `2025-12-${String(i + 1).padStart(2, '0')}`, label: `12/${i + 1}` }));
  const st: number[] = [], d: number[] = [];
  for (let i = 0; i < 8; i++) { st.push(0); d.push(i); if (i > 0) { st.push(1); d.push(i); } }
  const ds = { dates, stores: ['01', '02'], facts: { store: Int16Array.from(st), d: Int16Array.from(d) } } as unknown as Dataset;
  it('前週：店1は比べる日が無いので、今の側からも外す', () => {
    const r = comparePairs(ds, [7], 'wk', -1);
    expect(r.cur).toEqual([0 * SD + 7]);
    expect(r.base).toEqual([0 * SD + 0]);
    expect(r.have).toBe(2);
    expect(r.n).toBe(1);
  });
  it('店を選べば、その店だけ', () => {
    expect(comparePairs(ds, [7], 'wk', 1).cur).toEqual([]);
    expect(comparePairs(ds, [7], 'wk', 0).cur).toEqual([7]);
  });
});

describe('差の並べ替え', () => {
  const ds = { levels: [[], [], [], [['a', -1, '1'], ['b', -1, '2'], ['c', -1, '3']]] } as unknown as Dataset;
  const row = (id: number, a: number): TableRow => ({ id, t: [1, a, 0, 0], c: new Map(), ex: null });
  const v = { ...initialView, flat: 3, sk: 'chg', sd: 'a' as const };
  it('相手の側に記録があれば、相手に無い行は「売れていない」＝0 で差を出す（販売ゼロ。差の列と同じ cmpVal。T76-07）', () => {
    const base = new Map([[0, [1, 100, 0, 0] as [number, number, number, number]], [1, [1, 50, 0, 0] as [number, number, number, number]]]);
    // 差：0 は −80、1 は ＋10、2（相手で売れていない）は ＋30
    expect(sortRows(ds, v, [row(2, 30), row(0, 20), row(1, 60)], base).map((r) => r.id)).toEqual([0, 1, 2]);
    expect(sortRows(ds, { ...v, sd: 'd' }, [row(2, 30), row(0, 20), row(1, 60)], base).map((r) => r.id)).toEqual([2, 1, 0]);
  });
  it('相手の側に記録が無い（集計が無い）ときは、差で並べない', () => {
    expect(sortRows(ds, v, [row(2, 30), row(0, 20)], null).map((r) => r.id)).toEqual([2, 0]);
  });
});

describe('前日と比べる', () => {
  const dates = Array.from({ length: 3 }, (_, i) => ({ ymd: `2025-12-0${i + 1}`, label: `12/${i + 1}` }));
  const ds = { dates, stores: ['01'], facts: { store: Int16Array.from([0, 0, 0]), d: Int16Array.from([0, 1, 2]) } } as unknown as Dataset;
  it('1日前の同じ店の日と組む', () => {
    expect(comparePairs(ds, [2], 'day', -1)).toMatchObject({ cur: [2], base: [1], n: 1 });
    expect(comparePairs(ds, [1, 2], 'day', -1)).toMatchObject({ cur: [1, 2], base: [0, 1] });
  });
});
