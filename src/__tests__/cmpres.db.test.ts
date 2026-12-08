// 比較結果の正本（cmpres.ts）を本物の DuckDB で確かめる：表（compareSql）とグラフ（sideHoursSql・sideDaysSql）が、
// 同じ比べる組から同じ比較結果になる（T76-06）。日・週・月を変えても、元の集計値と比べる組は変わらない
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { cmpSides, parseCmp, type Pop } from '../lib/compare';
import { cmpResult, cmpResultKey, sidesStatus, statusText, tableCmpKey } from '../lib/cmpres';
import { cmpVal, compareSql, shapeCompare, shapeTable, tableSql, withBaseRows, type Cell } from '../lib/agg';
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
      expect(new Set(results.map((x) => x.r.raw.cur?.join() + '|' + x.r.raw.base?.join())).size).toBe(1);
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
  it('差し引き0：両方に記録はあるが差し引きの数量・金額・値引が 0 → 0 として出す。「売れていない」とは言わない（T77-04）', () => {
    const r: Rec[] = [];
    // 今週は 10個売って10個返品（差し引き 0）、前週は売れていない
    r.push({ store: '01', ymd: '2025-12-01', label: '12-01', dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 0, a: 0, d: 0 }] });
    r.push({ store: '01', ymd: '2025-12-08', label: '12-08', dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 10, a: 1000, d: 0 }, { h: 11, q: -10, a: -1000, d: 0 }] });
    const d = buildDataset(r, ['t.csv']);
    const s = cmpSides(d, parseCmp('wk'), selRange(d, '2025-12-08', '2025-12-08'), -1, ROOT)!;
    const res = cmpResult(d, s, [0, 0, 0, 0] as Cell, [0, 0, 0, 0] as Cell, 'a', 'sum', '');
    expect(res.status).toBe('net-zero');
    expect([res.amt.cur.v, res.amt.base.v, res.amt.diff.v]).toEqual([0, 0, 0]);
    expect(res.amt.rate.v).toBeNull();
    expect(statusText('net-zero', '', '')).toMatch(/差し引き/);
    expect(statusText('net-zero', '', '')).not.toMatch(/売れていません/);
    // 値引だけの記録があれば差し引き0ではない
    expect(cmpResult(d, s, [0, 0, -50, 0] as Cell, [0, 0, 0, 0] as Cell, 'd', 'sum', '').status).toBe('ok');
  });
  it('T77-03 集計が届いていない・失敗した側を 0 にしない（pending・error）', () => {
    const s = cmpSides(ds, parseCmp('wk'), selRange(ds, '2025-12-08', '2025-12-14'), -1, ROOT)!;
    const p = cmpResult(ds, s, [1, 100, 0, 0] as Cell, null, 'a', 'sum', '');
    expect(p.status).toBe('pending');
    expect([p.amt.base.v, p.amt.diff.v, p.amt.rate.v]).toEqual([null, null, null]);
    const e = cmpResult(ds, s, [1, 100, 0, 0] as Cell, [1, 80, 0, 0] as Cell, 'a', 'sum', '', '接続が切れました');
    expect(e.status).toBe('error');
    expect(e.amt.diff.v).toBeNull();
  });
  it('T77-01・02 全日未取込は、その店の取得範囲で決める（ほかの店の記録では決めない）。取得範囲の中で明細の無い日は記録なし', () => {
    const r: Rec[] = [];
    const add = (store: string, ymd: string) => r.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 1000, d: 0 }] });
    // 01店：12/1・12/2・12/3。05店：12/1 と 12/3（12/2 は取得範囲の中で明細なし）。07店：12/1 だけ（12/2・12/3 は未取込）
    add('01', '2025-12-01'); add('01', '2025-12-02'); add('01', '2025-12-03'); add('05', '2025-12-01'); add('05', '2025-12-03'); add('07', '2025-12-01');
    const d = buildDataset(r, ['t.csv']);
    const at = (store: number) => sidesStatus(cmpSides(d, parseCmp('day'), selRange(d, '2025-12-02', '2025-12-02'), store, ROOT)!);
    expect(at(2)).toBe('no-data');
    expect(at(1)).toBe('no-cur');
    expect(at(0)).toBe('ok');
  });
  it('T77-08 表の鮮度の key：店・階層・時間帯・除外・絞り込みが違えば別の結果', () => {
    const v0 = view({});
    const k0 = tableCmpKey(v0);
    for (const p of [{ store: 0 }, { path: [0] }, { h1: 10, h2: 12 }, { ex: ['3:0'] }, { sel: [[0], [], [], []] }, { cpop: 'st' as const }, { per: 'day' as const }]) expect(tableCmpKey({ ...v0, ...p })).not.toBe(k0);
  });
  it('鮮度の key：比べ方・尺度・指標が違えば別の結果（古い結果を新しい条件で出さない。T76-10）', () => {
    const base = { cmp: 'wk', per: 'sum' as const, metric: 'a' as const };
    expect(cmpResultKey({ ...base, cpop: 'st' }, 'x')).not.toBe(cmpResultKey({ ...base, cpop: 'pair' }, 'x'));
    expect(cmpResultKey({ ...base, per: 'day' }, 'x')).not.toBe(cmpResultKey(base, 'x'));
  });
});

// 複数の商品・時間帯・値引・返品・欠けのあるデータ（T77-07・09）
const recs7: Rec[] = [];
for (let t = Date.UTC(2025, 10, 24); t <= Date.UTC(2025, 11, 14); t += 864e5) {
  const ymd = new Date(t).toISOString().slice(0, 10), dd = new Date(t).getUTCDate();
  for (const [si, store] of ['01', '05', '07'].entries()) {
    if (store === '07' && ymd >= '2025-12-08') continue; // 07店は今週未取込
    if (store === '05' && dd % 5 === 0) continue; // 05店は5の倍数の日に記録なし
    for (const [ii, item] of [['1', 'みかん'], ['2', 'りんご']].entries()) {
      if (item[0] === '2' && store === '01' && ymd >= '2025-12-08') continue; // りんごは今週の01店で売れていない
      const a = 1000 * (si + 1) * (ii + 1) + dd * 10;
      recs7.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: item as [string, string],
        hours: [{ h: 10, q: 3, a, d: dd % 3 === 0 ? -30 : 0 }, { h: 15, q: dd % 7 === 0 ? -1 : 2, a: dd % 7 === 0 ? -200 : a / 2, d: 0 }] });
    }
  }
}
const ds7 = buildDataset(recs7, ['t.csv']);
let con7: DuckDBConnection;
const q7 = async (sql: string) => (await con7.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
beforeAll(async () => {
  con7 = await (await DuckDBInstance.create(':memory:')).connect();
  const f = ds7.facts;
  await con7.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  await con7.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
});
const v7 = (p: Partial<View>): View => ({ ...initialView, store: -1, period: 'r:2025-12-08:2025-12-14', from: 0, to: 0, axis: 'hour', cmp: 'wk', flat: 3, ...p });

describe('複数の商品・時間帯・値引・返品・欠けがあっても、表とグラフ・枠と全体が合う（T77-07・09）', () => {
  for (const cmp of ['wk', 'prev', 'p:r:2025-11-24:2025-11-30']) for (const pop of ['all', 'st', 'pair'] as Pop[]) {
    it(`${cmp}・${pop}：数量・金額・値引が表とグラフで同じ`, async () => {
      const v = v7({ cmp, cpop: pop });
      const s = cmpSides(ds7, parseCmp(cmp), selOfView(ds7, v), -1, ROOT, pop)!;
      const tot = async (sd: number[]) => shapeCompare((await q7(compareSql(ds7, v, sd))) as never).tot;
      const gcell = async (sd: number[], side: 'cur' | 'base', by: 'h' | 'd') => { const t = [0, 0, 0, 0] as Cell; for (const x of await q7((by === 'h' ? sideHoursSql : sideDaysSql)(ds7, parseCmp(cmp), ROOT, sd, ds7.hours, { ex: [], sel: [[], [], [], []] }, side))) { t[0] += Number(x.q); t[1] += Number(x.a); t[2] += Number(x.disc); t[3] += Number(x.dx); } return t; };
      const t = cmpResult(ds7, s, await tot(s.cur), await tot(s.base), 'a', 'sum', '');
      for (const by of ['h', 'd'] as const) {
        const g = cmpResult(ds7, s, await gcell(s.cur, 'cur', by), await gcell(s.base, 'base', by), 'a', 'sum', '');
        expect(g.raw).toEqual(t.raw);
        expect(g.amt.diff.v).toBeCloseTo(t.amt.diff.v!, 6);
        expect(g.decomp.qty.v ?? null).toEqual(t.decomp.qty.v ?? null);
      }
    });
  }
  it('T77-09 日・週・月の列の合計は、期間全体の合計と同じ（時間帯の表の合計とも同じ）', async () => {
    const totOf = async (v: View) => shapeTable(ds7, v, (await q7(tableSql(ds7, v))) as never);
    const hourTot = (await totOf(v7({ cmp: 'off', axis: 'hour' }))).tot;
    for (const dg of ['d', 'w', 'm'] as const) {
      const t = await totOf(v7({ cmp: 'off', axis: 'date', dg }));
      const colSum = [...t.totCol.values()].reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0]);
      expect(colSum.map(Math.round)).toEqual([t.tot[0], t.tot[1], t.tot[2]].map(Math.round));
      expect([t.tot[0], t.tot[1]]).toEqual([hourTot[0], hourTot[1]]);
    }
  });
  it('T77-05 期間の日がすべて未取込でも、日・週・月の表の SQL が通る', async () => {
    for (const axis of ['date', 'trend'] as const) for (const dg of ['d', 'w', 'm'] as const) {
      const v = v7({ cmp: 'off', axis, dg, period: 'r:2026-03-01:2026-03-20' });
      await expect(q7(tableSql(ds7, v))).resolves.toBeDefined();
    }
  });
  it('T77-06 新しく売れた行と、相手にのみ明細がある行を対称に扱う：行の差の合計＝全体の差', async () => {
    // 前週 みかん100・りんご80、今週 みかん120・いちご50 → 行の差 ＋20・−80・＋50 ＝ −10
    const mk = (id: number, a: number): [number, Cell] => [id, [1, a, 0, 0] as Cell];
    const cur = new Map([mk(0, 120), mk(2, 50)]), base = new Map([mk(0, 100), mk(1, 80)]);
    const rows = withBaseRows([...cur].map(([id, t]) => ({ id, t, c: new Map(), ex: null })), { rows: base });
    expect(rows.map((r) => r.id).sort()).toEqual([0, 1, 2]);
    const sum = rows.reduce((s, r) => s + cmpVal(cur.get(r.id), base.get(r.id), 'a').diff.v!, 0);
    expect(sum).toBe(-10);
  });
});

describe('UI77b の受入', () => {
  const R = (store: string, ymd: string, a: number): Rec => ({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a, d: 0 }] });
  it('T77b-01 両方の店がファイルを取り込んでいて、全店に明細の無い日（データの日の一覧にも無い）は記録なし', () => {
    // 01店・05店とも 12/1〜12/3 のファイル。12/2 はどちらの店も明細なし
    const d = buildDataset([R('01', '2025-12-01', 100), R('01', '2025-12-03', 120), R('05', '2025-12-01', 200), R('05', '2025-12-03', 220)], ['t.csv']);
    d.cover = [{ store: '01', from: '2025-12-01', to: '2025-12-03', file: 'a.csv', h0: 9, h1: 20 }, { store: '05', from: '2025-12-01', to: '2025-12-03', file: 'b.csv', h0: 9, h1: 20 }];
    expect(d.dates.some((x) => x.ymd === '2025-12-02')).toBe(false);
    const s = cmpSides(d, parseCmp('day'), selRange(d, '2025-12-02', '2025-12-02'), -1, ROOT)!;
    expect(sidesStatus(s)).toBe('no-cur');
    // 取得範囲の外（12/4）は全日未取込
    expect(sidesStatus(cmpSides(d, parseCmp('day'), selRange(d, '2025-12-04', '2025-12-04'), -1, ROOT)!)).toBe('no-data');
  });
  it('T77b-02 店を並べるとき、相手の店だけが未取込なら、相手の側の全日未取込', () => {
    const d = buildDataset([R('01', '2025-12-01', 100), R('01', '2025-12-02', 100), R('05', '2025-12-01', 200)], ['t.csv']);
    d.cover = [{ store: '01', from: '2025-12-01', to: '2025-12-02', file: 'a.csv', h0: 9, h1: 20 }, { store: '05', from: '2025-12-01', to: '2025-12-01', file: 'b.csv', h0: 9, h1: 20 }];
    const s = cmpSides(d, parseCmp('st:1'), selRange(d, '2025-12-02', '2025-12-02'), 0, ROOT)!;
    expect(sidesStatus(s)).toBe('no-base-data');
  });
  it('T77b-03 未集計・失敗のとき、元の集計値と尺度をかけた値も null（0 を持たない）', () => {
    const s = cmpSides(ds, parseCmp('wk'), selRange(ds, '2025-12-08', '2025-12-14'), -1, ROOT)!;
    const p = cmpResult(ds, s, [1, 100, 0, 0] as Cell, null, 'a', 'day', '');
    expect(p.status).toBe('pending');
    expect([p.raw.base, p.shown.base]).toEqual([null, null]);
    const e = cmpResult(ds, s, [1, 100, 0, 0] as Cell, [1, 80, 0, 0] as Cell, 'a', 'sum', '', 'x');
    expect([e.raw.cur, e.raw.base, e.shown.cur, e.shown.base]).toEqual([null, null, null, null]);
  });
  it('T77b-04 相手の側が未取込でも、今の側の値が届いていなければ pending（0 にしない）', () => {
    // 取得実績で比べる（今の側には組がある）。前日 11/30 は未取込
    const s = cmpSides(ds, parseCmp('day'), selRange(ds, '2025-12-01', '2025-12-01'), -1, ROOT, 'all')!;
    expect(sidesStatus(s)).toBe('no-base-data');
    const r = cmpResult(ds, s, null, null, 'a', 'sum', '');
    expect(r.status).toBe('pending');
    expect([r.raw.cur, r.shown.cur, r.amt.cur.v]).toEqual([null, null, null]);
    // 届けば、記録のある側の値は出し、状態は相手の側の全日未取込
    const r2 = cmpResult(ds, s, [1, 100, 0, 0] as Cell, null, 'a', 'sum', '');
    expect([r2.status, r2.amt.cur.v, r2.amt.base.v]).toEqual(['no-base-data', 100, null]);
  });
});
