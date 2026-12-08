// 表の日別を週・月にまとめる（CA04 の表側）。表とグラフで同じ暦・同じ枠（lib/grain.ts の dateCols）を使うことを、本物の DuckDB で確かめる。
// INV-T01（欠測で枠を消さない）・INV-T03（粒度を変えても合計は同じ）・日→列の読み替えが表・最終販売・マスを開く範囲で同じ
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { colDatesOf, colLabelOf, openableSel, shapeTable, tableSql } from '../lib/agg';
import { buckets, dateCols } from '../lib/grain';
import { calendarOfPeriod } from '../lib/period';
import { selOfView } from '../lib/datesel';
import { fillLast, lastRowsSql } from '../lib/lastsale';
import { initialView, type View } from '../state/store';

// 1店・2025-12-01〜2026-01-11。ただし 12/8〜12/14 の週は丸ごと記録なし。金額＝日の数字（日にちがわかるように）、最後に売れた時台は日ごとに 18 か 20
const recs: Rec[] = [];
for (let t = Date.UTC(2025, 11, 1); t <= Date.UTC(2026, 0, 11); t += 864e5) {
  const ymd = new Date(t).toISOString().slice(0, 10);
  if (ymd >= '2025-12-08' && ymd <= '2025-12-14') continue;
  const day = +ymd.slice(8, 10);
  recs.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'],
    hours: [{ h: 10, q: 1, a: day, d: 0 }, { h: day % 2 ? 18 : 20, q: 1, a: 0, d: 0 }] });
}
const ds = buildDataset(recs, ['t.csv']);
const amt = (ymd: string) => recs.find((r) => r.ymd === ymd)?.hours[0].a ?? 0;

let c: DuckDBConnection;
const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
beforeAll(async () => {
  c = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds.facts;
  await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
});
const view = (p: Partial<View>): View => ({ ...initialView, axis: 'date', period: 'all', ...p });
const table = async (v: View) => shapeTable(ds, v, await q(tableSql(ds, v)) as never);

describe('表の日別を週・月に', () => {
  it('週：列は暦の週。記録の無い週（12/8〜12/14）も列に残る（INV-T01）。名前に「記録なし」。年をまたぐので年を書く', async () => {
    const v = view({ dg: 'w' });
    const t = await table(v);
    expect(t.colKeys.map((k) => colLabelOf(ds, v, k))).toEqual([
      '2025/12/1〜12/7', '2025/12/8〜12/14（記録なし）', '2025/12/15〜12/21', '2025/12/22〜12/28', '2025/12/29〜1/4', '2026/1/5〜1/11',
    ]);
    expect(t.totCol.get(1)).toBeUndefined();
    expect(t.totCol.get(0)![1]).toBe(1 + 2 + 3 + 4 + 5 + 6 + 7);
  });
  it('INV-T03 日・週・月のどれでも、列の合計は同じ。グラフの日別の枠（buckets）と列ごとに同じ値', async () => {
    const sum = (m: Map<number, { 1: number }>) => [...m.values()].reduce((s, x) => s + x[1], 0);
    const d = await table(view({ dg: 'd' })), w = await table(view({ dg: 'w' })), m = await table(view({ dg: 'm' }));
    expect(sum(w.totCol)).toBe(sum(d.totCol));
    expect(sum(m.totCol)).toBe(sum(d.totCol));
    const bs = buckets(ds, calendarOfPeriod(ds, 'all'), 'm');
    bs.forEach((b, k) => expect(m.totCol.get(k)?.[1] ?? 0).toBe(b.ymds.reduce((s, y) => s + amt(y), 0)));
  });
  it('マスを開く範囲は、その列の日（表とグラフで同じ範囲）', () => {
    const v = view({ dg: 'w' });
    const dc = dateCols(ds, v)!;
    expect(colDatesOf(ds, v, 0, selOfView(ds, v))).toEqual(dc.bs[0].dates);
    expect(colDatesOf(ds, v, 1, selOfView(ds, v))).toEqual([]);
  });
  it('最終販売：週の列も、その週の店×日の中央値（日→列の読み替えが表と同じ）', async () => {
    const v = view({ dg: 'w', metric: 'l' });
    const t = await table(v);
    const lr = (await q(lastRowsSql(ds, v))).map((x) => ({ id: Number(x.id), sd: Number(x.sd), hx: x.hx == null ? null : Number(x.hx), ha: x.ha == null ? null : Number(x.ha) }));
    fillLast(v, t, lr, ds);
    // 12/1〜12/7：日の奇数は18・偶数は20 → 18,20,18,20,18,20,18 の中央値（下側）は 18
    expect(t.totCol.get(0)!.l).toBe(18);
    expect(t.totCol.get(1)).toBeUndefined();
  });
});

describe('#73 の審査（UI73-01〜03）', () => {
  it('T73-01 記録の無い週のマスは開かない（空の範囲を全期間に広げない）', () => {
    const v = view({ dg: 'w' });
    expect(openableSel(ds, v, 1, selOfView(ds, v))).toBeNull();
    expect(openableSel(ds, v, 0, selOfView(ds, v))!.dates).toEqual(dateCols(ds, v)!.bs[0].dates);
  });
  it('T73-02 列の名前は、集計した時の指定で作り、結果と一組で持つ', async () => {
    const vd = view({ dg: 'd' }), vw = view({ dg: 'w' });
    const td = await table(vd);
    // 日の結果に、日の名前（週に切り替えた直後でも、この結果の名前は日のまま）
    expect(td.colLabels!.get(0)).toBe(colLabelOf(ds, vd, 0));
    expect(td.colLabels!.get(0)).not.toBe(colLabelOf(ds, vw, 0));
  });
  it('T73-03 日ごとでも、記録の無い日の列は消えない（全店で未取込の日）', async () => {
    const v = view({ dg: 'd', period: 'r:2025-12-06:2025-12-16' });
    const t = await table(v);
    expect(t.colKeys).toHaveLength(11);
    expect(t.colKeys.map((k) => colLabelOf(ds, v, k)).filter((x) => x.includes('記録なし'))).toHaveLength(7);
  });
  it('T73-04 週の列とグラフの同じ週の金額・数量が同じ', async () => {
    const v = view({ dg: 'w' });
    const t = await table(v);
    const bs = buckets(ds, calendarOfPeriod(ds, 'all'), 'w');
    bs.forEach((b, k) => {
      const want = b.ymds.reduce((s, y) => s + amt(y), 0), wq = b.dates.length * 2;
      expect([t.totCol.get(k)?.[1] ?? 0, t.totCol.get(k)?.[0] ?? 0]).toEqual([want, wq]);
    });
  });
});
