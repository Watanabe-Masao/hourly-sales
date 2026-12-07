// マイナス（返品などで差し引きマイナス）の扱い：量は差し引きのまま、形（割合・累積）はマイナスを含めば出さない。
// 最終販売は、表・詳細・売り切れで同じ「時台の差し引き数量がプラス」
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { hasNeg, pctTxt, shapeOk, shareOk } from '../lib/net';
import { reach } from '../lib/scope';
import { marksOf } from '../ui/panel/GraphB';
import { halfOf } from '../ui/panel/HeatDrill';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { lastRowsSql } from '../lib/lastsale';
import { itemDaysSql } from '../lib/stockout';
import { NOSEL } from '../lib/cond';
import { initialView } from '../state/store';
import { applyGroups } from '../lib/groups';

describe('形（割合・累積）はマイナスを含めば出さない', () => {
  it('レビューの例：時台 100・−50・80（差し引き 130）。0 に置きかえると 180 で割ってしまう', () => {
    const v = [100, -50, 80];
    expect(v.reduce((a, b) => a + b, 0)).toBe(130);
    expect(shapeOk(v)).toBe(false);
    expect(reach(v, 0.5)).toBeNull();
    expect(marksOf(v).at.size).toBe(0);
    expect(marksOf(v).last).toBe(2); // 最後に売れた時台は出す（プラスの最後）
    expect(halfOf(v, [9, 10, 11])).toBe('対象外');
  });
  it('マイナスが無ければ今までどおり', () => {
    expect(reach([10, 30, 40, 20], 0.5)).toBe(2);
    expect([...marksOf([10, 30, 40, 20]).at.entries()]).toEqual([[1, [30]], [2, [50, 80]]]);
    expect(halfOf([10, 30, 40, 20], [9, 10, 11, 12])).toBe('11時台');
    expect(reach([0, 0], 0.5)).toBeNull();
  });
  it('割合：分母がプラスで、分子がマイナスでないときだけ', () => {
    expect(shareOk(30, 100)).toBeCloseTo(0.3);
    expect([shareOk(-5, 100), shareOk(5, 0), shareOk(5, -10)]).toEqual([null, null, null]);
    expect([pctTxt(0.437), pctTxt(0.054), pctTxt(null)]).toEqual(['44%', '5.4%', '—']);
    expect([hasNeg([1, 0, 2]), hasNeg([1, -1])]).toEqual([false, true]);
  });
});

describe('最終販売：時台の差し引き数量がプラス', () => {
  // 店01・1日・クラス1 の中に商品 A・B。A は 10時に 2個・18時に 2個、B は 18時に返品 −2個
  const r = (item: string, hs: [number, number][]): Rec => ({
    store: '01', ymd: '2025-12-01', label: '12/1', dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: [item, '商品' + item], hours: hs.map(([h, q]) => ({ h, q, a: q * 100, d: 0 })),
  });
  const raw = buildDataset([r('A', [[10, 2], [18, 2]]), r('B', [[18, -2]])], ['t.csv']);
  let c: DuckDBConnection;
  const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
  const load = async (ds: typeof raw) => {
    const f = ds.facts;
    await c.run('CREATE OR REPLACE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
    await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
  };
  beforeAll(async () => { c = await (await DuckDBInstance.create(':memory:')).connect(); });
  it('商品ごとなら A は 18時台。クラスでは 18時台の差し引きが 0 なので 10時台', async () => {
    await load(raw);
    const item = await q(lastRowsSql(raw, { ...initialView, flat: 3, metric: 'l' }));
    expect(item.find((x) => x.id === raw.levels[3].findIndex((l) => l[2] === 'A'))!.hx).toBe(18);
    const cls = await q(lastRowsSql(raw, { ...initialView, path: [0, 0], metric: 'l' }));
    expect(cls[0].hx).toBe(10);
  });
  it('まとめた単品（A と B をまとめる）でも同じ決まり。売れた日の数も同じ決まりで数える', async () => {
    const g = applyGroups(raw, [{ name: 'AB', cls: '61/611/6111', items: ['A|商品A', 'B|商品B'] }]);
    await load(g);
    const rows = await q(lastRowsSql(g, { ...initialView, flat: 3, metric: 'l' }));
    expect(rows[0].hx).toBe(10);
    expect(await q(itemDaysSql(g, 0, [0], null, { ex: [], sel: NOSEL }))).toEqual([{ k: g.groups![0].id, n: 1 }]);
  });
});
