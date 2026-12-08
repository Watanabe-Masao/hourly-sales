// 比較結果の正本（cmpres.ts）を本物の DuckDB で確かめる：表（compareSql）とグラフ（sideHoursSql・sideDaysSql）が、
// 同じ比べる組から同じ比較結果になる（T76-06）。日・週・月を変えても、元の集計値と比べる組は変わらない
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { cmpSides, parseCmp, type Pop } from '../lib/compare';
import { cmpResult, cmpResultKey, sidesStatus, statusText } from '../lib/cmpres';
import { compareSql, shapeCompare, type Cell } from '../lib/agg';
import { sideDaysSql, sideHoursSql, ROOT } from '../lib/scope';
import { selOfView, selRange } from '../lib/datesel';
import { initialView, type View } from '../state/store';

// 前週（12/1〜7）：01店 100・05店 200・07店 300（千円）。今週（12/8〜14）：01店 110・05店 220・07店は未取込
const recs: Rec[] = [];
const put = (store: string, from: number, total: number) => {
  for (let k = 0; k < 7; k++) {
    const ymd = `2025-12-${String(from + k).padStart(2, '0')}`;
    recs.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 2, a: (total * 1000) / 7, d: 0 }] });
  }
};
put('01', 1, 100); put('05', 1, 200); put('07', 1, 300); put('01', 8, 110); put('05', 8, 220);
const ds = buildDataset(recs, ['t.csv']);

let con: DuckDBConnection;
const q = async (sql: string) => (await con.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
beforeAll(async () => {
  con = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds.facts;
  await con.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  await con.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
});

const view = (p: Partial<View>): View => ({ ...initialView, store: -1, period: 'r:2025-12-08:2025-12-14', from: 0, to: 0, axis: 'hour', cmp: 'wk', ...p });
/** 表と同じ作り方（useCompare）：compareSql の合計から cmpResult */
const tableRes = async (v: View) => {
  const s = cmpSides(ds, parseCmp(v.cmp), selOfView(ds, v), v.store, ROOT, v.cpop)!;
  const tot = async (sd: number[]) => shapeCompare((await q(compareSql(ds, { ...v, store: -1 }, sd))) as never).tot;
  return { s, r: cmpResult(ds, s, await tot(s.cur), await tot(s.base), 'a', v.per, cmpResultKey(v, '')) };
};
/** グラフと同じ作り方（CmpView）：時台・日ごとの行を足した数量・金額から cmpResult */
const graphRes = async (v: View, by: 'h' | 'd') => {
  const s = cmpSides(ds, parseCmp(v.cmp), selOfView(ds, v), v.store, ROOT, v.cpop)!;
  const sq = by === 'h' ? sideHoursSql : sideDaysSql;
  const cond = { ex: v.ex, sel: v.sel };
  const cell = async (sd: number[], side: 'cur' | 'base') => { const t = [0, 0, 0, 0] as Cell; for (const x of await q(sq(ds, parseCmp(v.cmp), ROOT, sd, ds.hours, cond, side))) { t[0] += Number(x.q); t[1] += Number(x.a); } return t; };
  return cmpResult(ds, s, await cell(s.cur, 'cur'), await cell(s.base, 'base'), 'a', v.per, cmpResultKey(v, ''));
};
const k = (x: number | null) => (x == null ? null : Math.round(x));

describe('表とグラフが同じ比較結果（T76-06）', () => {
  for (const pop of ['all', 'st', 'pair'] as Pop[]) {
    it(`${pop}：金額・差・増減率が表とグラフ（時台・日ごと）で同じ。日・週・月を変えても同じ`, async () => {
      const results = [];
      for (const dg of ['d', 'w', 'm'] as const) {
        const v = view({ cpop: pop, dg });
        const t = await tableRes(v);
        results.push(t);
        for (const by of ['h', 'd'] as const) {
          const g = await graphRes(v, by);
          expect([k(g.amt.cur.v), k(g.amt.base.v), k(g.amt.diff.v)]).toEqual([k(t.r.amt.cur.v), k(t.r.amt.base.v), k(t.r.amt.diff.v)]);
          expect(g.amt.rate.v).toBeCloseTo(t.r.amt.rate.v!, 9);
        }
      }
      // 日・週・月で、比べる組と元の集計値は変わらない
      expect(new Set(results.map((x) => x.s.cur.join() + '|' + x.s.base.join())).size).toBe(1);
      expect(new Set(results.map((x) => x.r.raw.cur.join() + '|' + x.r.raw.base.join())).size).toBe(1);
    });
  }
  it('審査の例の数字：取得実績 600→330（−45%）、共通店舗 300→330（＋10%）', async () => {
    const a = (await tableRes(view({ cpop: 'all' }))).r, s = (await tableRes(view({ cpop: 'st' }))).r;
    expect([k(a.amt.base.v! / 1000), k(a.amt.cur.v! / 1000)]).toEqual([600, 330]);
    expect(a.amt.rate.v).toBeCloseTo(-0.45, 9);
    expect([k(s.amt.base.v! / 1000), k(s.amt.cur.v! / 1000)]).toEqual([300, 330]);
    expect(s.amt.rate.v).toBeCloseTo(0.1, 9);
    // 数量の分と単価の分を足すと金額の差（要因も結果の中）
    expect(s.decomp.qty.v! + s.decomp.price.v!).toBeCloseTo(s.amt.diff.v!, 6);
  });
});

describe('算出の状態（記録なし・全日未取込・共通店舗なし・対応日なし・販売ゼロ。UI75b-07・UI76-07・T76-07）', () => {
  const st = (period: string, cmp: string, pop?: Pop, d = ds) => sidesStatus(cmpSides(d, parseCmp(cmp), selOfView(d, { period, from: 0, to: 0 }), -1, ROOT, pop)!);
  it('全日未取込：今の側・相手の側', () => {
    expect(st('r:2025-12-20:2025-12-21', 'wk')).toBe('no-data');
    expect(st('r:2025-12-01:2025-12-01', 'day')).toBe('no-base-data');
  });
  it('共通店舗なし・対応日なし・記録なしを分ける', () => {
    // 01店は前週だけ、05店は今週だけ
    const r: Rec[] = [];
    const add = (store: string, ymd: string, a = 1000) => r.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a, d: 0 }] });
    add('01', '2025-12-01'); add('05', '2025-12-08');
    const d1 = buildDataset(r, ['t.csv']);
    expect(st('r:2025-12-08:2025-12-08', 'wk', 'st', d1)).toBe('no-common');
    expect(st('r:2025-12-08:2025-12-08', 'wk', 'pair', d1)).toBe('no-common');
    expect(st('r:2025-12-08:2025-12-08', 'wk', 'all', d1)).toBe('ok');
    // 01店が両方の週にあるが、対応する曜日が違う
    add('01', '2025-12-09');
    const d2 = buildDataset(r, ['t.csv']);
    expect(st('r:2025-12-08:2025-12-09', 'wk', 'pair', d2)).toBe('no-pair');
    expect(st('r:2025-12-08:2025-12-09', 'wk', 'st', d2)).toBe('ok');
    expect(statusText('no-pair', '今', '前週')).toMatch(/対応日なし/);
  });
  it('販売ゼロ：両方に記録はあるが売れていない → 0 として出す（記録なしとは別）', () => {
    const r: Rec[] = [];
    for (const ymd of ['2025-12-01', '2025-12-08']) r.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 0, a: 0, d: 0 }] });
    const d = buildDataset(r, ['t.csv']);
    const s = cmpSides(d, parseCmp('wk'), selRange(d, '2025-12-08', '2025-12-08'), -1, ROOT)!;
    const res = cmpResult(d, s, [0, 0, 0, 0] as Cell, [0, 0, 0, 0] as Cell, 'a', 'sum', '');
    expect(res.status).toBe('zero');
    expect([res.amt.cur.v, res.amt.base.v, res.amt.diff.v]).toEqual([0, 0, 0]);
    expect(res.amt.rate.v).toBeNull();
  });
  it('鮮度の key：比べ方・尺度・指標が違えば別の結果（古い結果を新しい条件で出さない。T76-10）', () => {
    const base = { cmp: 'wk', per: 'sum' as const, metric: 'a' as const };
    expect(cmpResultKey({ ...base, cpop: 'st' }, 'x')).not.toBe(cmpResultKey({ ...base, cpop: 'pair' }, 'x'));
    expect(cmpResultKey({ ...base, per: 'day' }, 'x')).not.toBe(cmpResultKey(base, 'x'));
  });
});
