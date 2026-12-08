// 並べる集計を本物の DuckDB で確かめる（UI71c-01・02）。正解は手計算。
// 表（cmpRowSql）とグラフ（sideHoursSql）が、同じ条件関数（sideWhere）で同じ数字になること
import { selDates } from '../lib/datesel';
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { cmpKey, cmpSides } from '../lib/compare';
import { sideHoursSql, type Node } from '../lib/scope';
import { cmpDiffVal, zero, type Cell } from '../lib/agg';
import { cmpRowSql } from '../ui/useTable';
import { initialView, type View } from '../state/store';
import { exKey } from '../lib/sql';

// 1店・1日。果物（クラス C1：商品 A・B）、野菜（商品 V）。A と B はレビューの検算例
const H = [10, 11, 12];
const mk = (dept: [string, string], cls: [string, string], item: [string, string], qa: number[]): Rec => ({
  store: '01', ymd: '2025-12-01', label: '12/01', dept, line: [dept[0] + '1', 'L'], cls, item, hours: H.map((h, i) => ({ h, q: qa[i] ? 1 : 0, a: qa[i], d: 0 })),
});
const ds = buildDataset([
  mk(['61', '果物'], ['6111', 'C1'], ['A', '商品A'], [100, 0, 30]),
  mk(['61', '果物'], ['6111', 'C1'], ['B', '商品B'], [80, 50, 0]),
  mk(['71', '野菜'], ['7111', 'C2'], ['V', '商品V'], [7, 8, 9]),
], ['t.csv']);
const item = (c: string) => ds.levels[3].findIndex((x) => x[2] === c);
const dept = (c: string) => ds.levels[0].findIndex((x) => x[2] === c);

let con: DuckDBConnection;
const q = async (sql: string) => (await con.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
beforeAll(async () => {
  con = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds.facts;
  await con.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  await con.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
});
const view = (p: Partial<View>): View => ({ ...initialView, store: 0, period: 'd:0', axis: 'hour', ...p });
const tableSum = async (v: View) => (await q(cmpRowSql(ds, v))).reduce((s, r) => s + Number(r.a), 0);
const graphSum = async (v: View, cur: Node) => {
  const c = { k: 'node' as const, node: JSON.parse(`[${v.cmp.slice(2).replace(':', ',')}]`) as Node };
  const s = cmpSides(ds, c, selDates(ds, [0]), 0, cur)!;
  return (await q(sideHoursSql(ds, c, s.baseNode, s.base, H, { ex: v.ex, sel: v.sel }, 'base'))).reduce((t, r) => t + Number(r.a), 0);
};

describe('表とグラフで、並べる相手の数字が同じ（同じ sideWhere）', () => {
  it('A に絞ったまま B と並べる：B は 130（絞り込みは基準だけ）', async () => {
    const v = view({ path: [dept('61'), 0, 0], sel: [[], [], [], [item('A')]], cmp: cmpKey({ k: 'node', node: [3, item('B')] }) });
    expect(await tableSum(v)).toBe(130);
    expect(await graphSum(v, [3, item('A')])).toBe(130);
  });
  it('UI71c-01 外した果物を開いて全部門と並べる：表もグラフも、全部門は果物を除いた 24（除外は相手の項目に従う）', async () => {
    const v = view({ path: [dept('61')], ex: [exKey(0, dept('61'))], cmp: cmpKey({ k: 'node', node: [-1, 0] }) });
    expect(await tableSum(v)).toBe(7 + 8 + 9);
    expect(await graphSum(v, [0, dept('61')])).toBe(7 + 8 + 9);
  });
  it('外した果物を開いて野菜と並べる：野菜は 24', async () => {
    const v = view({ path: [dept('61')], ex: [exKey(0, dept('61'))], cmp: cmpKey({ k: 'node', node: [0, dept('71')] }) });
    expect(await tableSum(v)).toBe(24);
    expect(await graphSum(v, [0, dept('61')])).toBe(24);
  });
});

describe('UI71c-02 片方が売れていない時台も差を出す（記録はある）', () => {
  it('A と B：10時 +20・11時 −50・12時 +30・計 0', async () => {
    const v = view({ path: [dept('61'), 0, 0], cmp: cmpKey({ k: 'node', node: [3, item('B')] }) });
    const rows = await q(cmpRowSql(ds, v));
    const b = new Map(rows.map((r) => [Number(r.k), [Number(r.q), Number(r.a), Number(r.disc), Number(r.dx)] as Cell]));
    const aRows = await q(`SELECT h AS k, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts WHERE item = ${item('A')} AND a <> 0 GROUP BY 1`);
    const a = new Map(aRows.map((r) => [Number(r.k), [Number(r.q), Number(r.a), 0, 0] as Cell]));
    // 11時台は A の行が無い（売れていない）。B の 12時台も 0
    expect(a.has(11)).toBe(false);
    expect(H.map((h) => cmpDiffVal(a.get(h), b.get(h) ?? zero(), 'a'))).toEqual([20, -50, 30]);
    const tot = (m: Map<number, Cell>) => { const t = zero(); for (const x of m.values()) for (let i = 0; i < 4; i++) t[i] += x[i]; return t; };
    expect(cmpDiffVal(tot(a), tot(b), 'a')).toBe(0);
  });
  it('記録のある店×日が無い列（null）は差を出さない', () => {
    expect(cmpDiffVal([1, 100, 0, 0] as Cell, null, 'a')).toBeNull();
    expect(cmpDiffVal(undefined, [1, 50, 0, 0] as Cell, 'a')).toBe(-50);
  });
});
