// 合計・1日平均の共通化：分母は記録のある日（coverage.ts の recDays）。1日平均は、いつも元の合計 ÷ 元の分母から計算し直す
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { metricVal, shapeTable, tableSql } from '../lib/agg';
import { DEFS, SCALE, discRate, metricScale, perDayCell, scaled, share, shownCell } from '../lib/metrics';
import { fmtQty } from '../lib/fmt';
import { initialView, type View } from '../state/store';

// 第1週（12/1〜12/7）：7日とも 100 ⇒ 700。第2週（12/8〜12/14）：12/8〜12/10 の3日だけ 200 ⇒ 600、残り4日は記録なし
const recs: Rec[] = [];
for (let d = 1; d <= 10; d++) {
  const ymd = `2025-12-${String(d).padStart(2, '0')}`, a = d <= 7 ? 100 : 200;
  recs.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 2, a, d: 0 }] });
}
const ds = buildDataset(recs, ['t.csv']);
let c: DuckDBConnection;
const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
beforeAll(async () => {
  c = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds.facts;
  await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
});
const view = (p: Partial<View>): View => ({ ...initialView, axis: 'date', period: 'r:2025-12-01:2025-12-14', dg: 'w', ...p });

describe('1日平均の分母と計算し直し', () => {
  it('週の1日平均：第1週 700÷7＝100、第2週 600÷3＝200。全期間は 1300÷10＝130（週の平均の平均 150 ではない）', async () => {
    const v = view({});
    const t = shapeTable(ds, v, await q(tableSql(ds, v)) as never);
    expect([t.den!.get(0), t.den!.get(1), t.denTot]).toEqual([7, 3, 10]);
    const per = (cell: number[] | undefined, n: number) => perDayCell(cell!, n)![1];
    expect(per(t.totCol.get(0), t.den!.get(0)!)).toBe(100);
    expect(per(t.totCol.get(1), t.den!.get(1)!)).toBe(200);
    expect(per(t.tot, t.denTot!)).toBe(130);
    expect((100 + 200) / 2).not.toBe(130);
  });
  it('日・週・月のどれでも、全期間の1日平均は同じ（元の合計 ÷ 元の分母）', async () => {
    for (const dg of ['d', 'w', 'm'] as const) {
      const v = view({ dg });
      const t = shapeTable(ds, v, await q(tableSql(ds, v)) as never);
      expect(perDayCell(t.tot, t.denTot!)![1]).toBe(130);
    }
  });
  it('単価・値引率は、1日平均にしても変わらない（同じセルを同じ日数で割るので計算し直しても同じ）', async () => {
    const v = view({});
    const t = shapeTable(ds, v, await q(tableSql(ds, v)) as never);
    expect(metricVal(perDayCell(t.tot, t.denTot!)! as never, 'p')).toBe(metricVal(t.tot, 'p'));
  });
  it('記録のある日が無ければ 1日平均は出さない', () => expect(perDayCell([1, 2, 0, 0], 0)).toBeNull());
});

describe('どの指標も、合計・1日平均の扱いを定義している（画面で決めない）', () => {
  it('DEFS のすべてに SCALE がある', () => { for (const d of DEFS) expect(SCALE[d.id], d.id).toBeTruthy(); });
  it('表の指標：金額・数量・値引は足せる、単価は計算し直す、最終販売は対象外', () => {
    expect(['a', 'q', 'd', 'p', 'l'].map((m) => metricScale(m as never))).toEqual(['sum', 'sum', 'sum', 'ratio', 'stat']);
  });
});

describe('#74 の審査（UI74-01〜06）', () => {
  it('T74-01 元の合計・分母・表示する値を別々に持つ（1日平均をもう一度割らない）', () => {
    const w = scaled(700, 7, 'day');
    expect([w.total, w.days, w.avg.v, w.shown.v]).toEqual([700, 7, 100, 100]);
    expect(scaled(700, 7, 'sum').shown.v).toBe(700);
  });
  it('T74-04 記録のある日が 0 なら1日平均は算出不可（1日に置きかえない）', () => {
    expect(scaled(0, 0, 'day').shown.why).toBe('zero-den');
    expect(shownCell([3, 700, 0, 0], 0, 'day')).toBeNull();
    expect(shownCell([3, 700, 0, 0], 0, 'sum')).toEqual([3, 700, 0, 0]);
  });
  it('T74-05 単価・値引率・構成比は、合計でも1日平均でも同じ', () => {
    const c: [number, number, number, number] = [7, 700, -54, -50], a = [3, 300, 0, 0], b = [4, 400, 0, 0];
    const d = shownCell(c, 7, 'day')!;
    expect(discRate(d as typeof c).v).toBeCloseTo(discRate(c).v!);
    expect(metricVal(d as never, 'p')).toBeCloseTo(metricVal(c as never, 'p')!);
    expect(share(shownCell(a, 7, 'day')![1], [shownCell(a, 7, 'day')![1], shownCell(b, 7, 'day')![1]]).v).toBeCloseTo(share(a[1], [a[1], b[1]]).v!);
  });
  it('T74-06 7日で3個の1日平均は 0.43個（0 に丸めない）', () => {
    expect(fmtQty(scaled(3, 7, 'day').shown.v!)).toBe('0.43');
    expect(fmtQty(12)).toBe('12');
  });
});
