// 組み立てた SQL を、本物の DuckDB（Node 版）で動かして確かめる。ブラウザの DuckDB-WASM と同じ SQL の方言
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset, type Dataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { tableSql } from '../lib/agg';
import { panelSql } from '../lib/scope';
import { closeSql } from '../lib/stockout';
import { exKey } from '../lib/sql';
import { NOSEL } from '../lib/cond';
import { lastRowsSql, lastStoreSql } from '../lib/lastsale';
import { initialView, type View } from '../state/store';

const rec = (store: string, ymd: string, dept: string, item: string, hs: [number, number, number][]): Rec => ({
  store, ymd, label: ymd.slice(5), dept: [dept, '部門' + dept], line: [dept + '1', 'ライン' + dept], cls: [dept + '11', 'クラス' + dept], item: [item, '商品' + item],
  hours: hs.map(([h, q, a]) => ({ h, q, a, d: -a / 10 })),
});
const ds: Dataset = buildDataset([
  rec('01', '2026-01-01', '61', '1', [[9, 1, 100], [10, 2, 200]]),
  rec('01', '2026-01-01', '62', '2', [[9, 3, 300], [18, 1, 50]]),
  rec('01', '2026-01-02', '61', '1', [[11, 4, 400]]),
  rec('02', '2026-01-01', '61', '3', [[20, 1, 70]]),
], ['t.csv']);

let c: DuckDBConnection;
const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));

beforeAll(async () => {
  c = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds.facts;
  await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  const rows = [...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`);
  await c.run(`INSERT INTO facts VALUES ${rows.join(',')}`);
});

const view = (p: Partial<View>): View => ({ ...initialView, ...p });
const dept = (code: string) => ds.levels[0].findIndex((x) => x[2] === code);

describe('SQL を DuckDB で動かす', () => {
  it('表：部門ごとの金額。外した部門には印がつき、行には残る', async () => {
    const r = await q(tableSql(ds, view({ axis: 'date', ex: [exKey(0, dept('62'))] })));
    const by = (id: number) => r.filter((x) => x.id === id);
    expect(by(dept('61')).reduce((s, x) => s + (x.a as number), 0)).toBe(770);
    expect(by(dept('61')).every((x) => x.x === false)).toBe(true);
    expect(by(dept('62')).every((x) => x.x === true)).toBe(true);
  });
  it('表：時間帯で絞る・店で絞る', async () => {
    const r = await q(tableSql(ds, view({ axis: 'date', h1: 9, h2: 10, store: ds.stores.indexOf('01') })));
    expect(r.reduce((s, x) => s + (x.a as number), 0)).toBe(600);
  });
  it('表：外した部門を開くと、その中身は外さずに集計する', async () => {
    const id = dept('62');
    const r = await q(tableSql(ds, view({ axis: 'date', path: [id], ex: [exKey(0, id)] })));
    expect(r.every((x) => x.x === false)).toBe(true);
    expect(r.reduce((s, x) => s + (x.a as number), 0)).toBe(350);
  });
  it('パネル：合計は除外を引き、時間で絞る', async () => {
    const all = ds.dates.map((_, i) => i);
    const s = panelSql(ds, { node: [-1, 0], store: -1, dates: all, hours: [9, 10, 11] }, all, { ex: [exKey(0, dept("62"))], sel: NOSEL });
    const [t] = await q(s.tot);
    expect(t.a).toBe(700);
    const kids = await q(s.kidsH);
    expect(kids.every((x) => x.k === dept('61'))).toBe(true);
  });
  it('絞り込み：選んだ部門だけを集計する（表もパネルも）', async () => {
    const sel = [[dept('62')], [], [], []];
    const r = await q(tableSql(ds, view({ axis: 'date', sel })));
    expect(r.reduce((s, x) => s + (x.a as number), 0)).toBe(350);
    const all = ds.dates.map((_, i) => i);
    const [t] = await q(panelSql(ds, { node: [-1, 0], store: -1, dates: all, hours: ds.hours }, all, { ex: [], sel }).tot);
    expect(t.a).toBe(350);
  });
  it('最終販売：行ごと・店日ごとの最後の時台。外した部門は hx に入れない', async () => {
    const v0 = view({ axis: 'date', ex: [exKey(0, dept('62'))] });
    const r = await q(lastRowsSql(ds, v0));
    const by = (id: number, d: number, st = 0) => r.find((x) => x.id === id && x.sd === st * 100000 + d);
    expect(by(dept('61'), 0)).toMatchObject({ hx: 10, ha: 10 });
    expect(by(dept('62'), 0)).toMatchObject({ hx: null, ha: 18 });
    const s = await q(lastStoreSql(ds, v0));
    expect(s.find((x) => x.sd === 0)?.h).toBe(18);
  });
  it('売り切れ：閉店は、その日に売れた最後の時台', async () => {
    const r = await q(closeSql(ds.stores.indexOf('01'), [0, 1]));
    expect(Object.fromEntries(r.map((x) => [x.d, x.c]))).toEqual({ 0: 18, 1: 11 });
  });
  it('空の日のリストでも、SQL として正しく、何も当たらない', async () => {
    expect(await q(closeSql(0, []))).toEqual([]);
  });
});
