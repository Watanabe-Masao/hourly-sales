// 比べるための集計を、本物の DuckDB で確かめる（数値の誤表示の検算。正解は手計算）
// R18：列を時間帯にして時間帯を絞ると、前は時間帯の絞り込みが外れ、日の番号を時間帯として読んでいた
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset, type Dataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { compareSql, shapeCompare, exFlag } from '../lib/agg';
import { comparePairs } from '../lib/compare';
import { exKey } from '../lib/sql';
import { initialView, type View } from '../state/store';

// 1店・1商品。前週（12/1）と今週（12/8）。時台ごとの金額（レビューの検算例）
const H: [number, number, number][] = [[9, 20000, 60000], [10, 30000, 35000], [11, 40000, 45000], [12, 10000, 20000]];
const rec = (ymd: string, item: string, col: 1 | 2, scale = 1): Rec => ({
  store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'ライン'], cls: ['6111', 'クラス'], item: [item, '商品' + item],
  hours: H.map((x) => ({ h: x[0], q: 1, a: x[col] * scale, d: 0 })),
});
// 間の日（12/2〜12/7）も置く（日の番号が時台の数と重なるように。前は日の番号 9〜12 が時間帯の範囲に入ると合計に入っていた）
const fill = Array.from({ length: 6 }, (_, i) => rec(`2025-12-0${i + 2}`, '1', 1, 0.001));
const ds: Dataset = buildDataset([rec('2025-12-01', '1', 1), rec('2025-12-08', '1', 2), rec('2025-12-01', '2', 1, 0.5), rec('2025-12-08', '2', 2, 0.5), ...fill], ['t.csv']);
const day = (ymd: string) => ds.dates.findIndex((d) => d.ymd === ymd);
const item = (c: string) => ds.levels[3].findIndex((x) => x[2] === c);

let c: DuckDBConnection;
const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
beforeAll(async () => {
  c = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds.facts;
  await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
});
const view = (p: Partial<View>): View => ({ ...initialView, period: `d:${day('2025-12-08')}`, path: [0, 0, 0], cmp: 'wk', ...p });
const run = async (v: View) => {
  const cp = comparePairs(ds, [day('2025-12-08')], 'wk', -1);
  return { base: shapeCompare(await q(compareSql(ds, v, cp.base)) as never), cur: shapeCompare(await q(compareSql(ds, v, cp.cur)) as never) };
};

describe('比べるための集計（前週）', () => {
  it('列が時間帯で 10〜11時台 を選ぶ：その時間帯だけで比べる（70,000円 → 80,000円）', async () => {
    const r = await run(view({ axis: 'hour', h1: 10, h2: 11 }));
    expect(r.base.rows.get(item('1'))![1]).toBe(70000);
    expect(r.cur.rows.get(item('1'))![1]).toBe(80000);
    expect(r.base.tot[1]).toBe(70000 + 35000);
    expect(r.cur.tot[1]).toBe(80000 + 40000);
  });
  it('列が日別でも時間帯でも、同じ時間帯なら同じ数字', async () => {
    const a = await run(view({ axis: 'hour', h1: 10, h2: 11 })), b = await run(view({ axis: 'date', h1: 10, h2: 11 })), s = await run(view({ axis: 'store', h1: 10, h2: 11 }));
    expect(b.base.tot).toEqual(a.base.tot); expect(s.base.tot).toEqual(a.base.tot);
    expect(b.cur.tot).toEqual(a.cur.tot);
  });
  it('終日なら 100,000円 → 160,000円', async () => {
    const r = await run(view({ axis: 'hour' }));
    expect([r.base.rows.get(item('1'))![1], r.cur.rows.get(item('1'))![1]]).toEqual([100000, 160000]);
  });
  it('外した商品は、行にも合計にも入れない', async () => {
    const r = await run(view({ axis: 'hour', ex: [exKey(3, item('2'))] }));
    expect(r.base.rows.has(item('2'))).toBe(false);
    expect(r.base.tot[1]).toBe(100000);
    expect(exFlag([])).toBe('FALSE');
  });
});

describe('数として読めないものは出さない', () => {
  it('単価：数量が 0 以下なら出さない（返品で差し引きマイナスなど）', async () => {
    const { metricVal } = await import('../lib/agg');
    expect(metricVal([2, 300, 0, 0], 'p')).toBe(150);
    expect(metricVal([0, 300, 0, 0], 'p')).toBeNull();
    expect(metricVal([-1, -150, 0, 0], 'p')).toBeNull();
  });
});
