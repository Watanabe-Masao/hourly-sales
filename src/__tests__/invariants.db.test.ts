// 不変条件（どの見方をしても、同じものは同じ数字になる）を、本物の DuckDB と画面と同じ集計の入り口で確かめる。
// 正解は、アプリのコードを使わず、手で作った明細をそのままループで足して出す（アプリと同じ間違いをしないため）。
//
// 手で作るデータ：3店 × 14日（2025-12-01〜12-14）、2部門・3クラス・5商品、9〜12時。
//  ・返品：01店 12/03 10時の「りんご」は −2点 −300円
//  ・値引：果物は 11時に 1点あたり 54円（税込。8% で税抜 50円）、花きは 12時に 110円（税込。10% で税抜 100円）
//  ・記録の無い店×日：03店 12/05〜12/06 は明細なし
//  ・まとめ：「みかん」と「山北みかん」（同じクラス）を「みかんネット」にまとめる
//  ・取り込み直し：同じ明細を、もう一度追加で読み込む
import { beforeAll, describe, expect, it } from 'vitest';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { appendWithAudit, buildDataset, type Dataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { tableSql, shapeTable, type TableData } from '../lib/agg';
import { applyGroups, clsKey, itemKey } from '../lib/groups';
import { share, shareBy } from '../lib/metrics';
import { initialView, type View } from '../state/store';

// ---------------------------------------------------------------- 手で作る明細
const STORES = ['01', '02', '03'];
const DAYS = Array.from({ length: 14 }, (_, i) => `2025-12-${String(i + 1).padStart(2, '0')}`);
const HOURS = [9, 10, 11, 12];
type It = { dept: [string, string]; line: [string, string]; cls: [string, string]; item: [string, string]; price: number };
const FRUIT: [string, string] = ['61', '果物'], FLOWER: [string, string] = ['71', '花き'];
const ITEMS: It[] = [
  { dept: FRUIT, line: ['611', '国産果物'], cls: ['6111', 'りんご類'], item: ['1001', 'りんご'], price: 150 },
  { dept: FRUIT, line: ['611', '国産果物'], cls: ['6112', 'かんきつ'], item: ['1002', 'みかん'], price: 300 },
  { dept: FRUIT, line: ['611', '国産果物'], cls: ['6112', 'かんきつ'], item: ['1003', '山北みかん'], price: 400 },
  { dept: FLOWER, line: ['711', '切花'], cls: ['7111', '仏花'], item: ['2001', '仏花小'], price: 500 },
  { dept: FLOWER, line: ['711', '切花'], cls: ['7111', '仏花'], item: ['2002', '仏花大'], price: 800 },
];
/** 店・日・商品・時台の数量（手で決められる簡単な式） */
const qtyOf = (s: number, d: number, i: number, h: number) => ((s + 1) * (d + 2) + i * 3 + h) % 5;
const missing = (s: number, d: number) => s === 2 && (d === 4 || d === 5);

function makeRecs(): Rec[] {
  const out: Rec[] = [];
  STORES.forEach((st, s) => DAYS.forEach((ymd, d) => {
    if (missing(s, d)) return;
    ITEMS.forEach((it, i) => {
      const hours = HOURS.map((h) => {
        let q = qtyOf(s, d, i, h), a = q * it.price;
        if (s === 0 && d === 2 && i === 0 && h === 10) { q = -2; a = -300; } // 返品
        const disc = q > 0 && it.dept === FRUIT && h === 11 ? q * 54 : q > 0 && it.dept === FLOWER && h === 12 ? q * 110 : 0;
        return { h, q, a, d: disc };
      });
      out.push({ store: st, ymd, label: ymd.slice(5), dept: it.dept, line: it.line, cls: it.cls, item: it.item, hours });
    });
  }));
  return out;
}
const RECS = makeRecs();

/** 正解：明細をそのまま足す（アプリのコードを使わない） */
function expectSum(pick: (r: Rec, h: number) => boolean) {
  let q = 0, a = 0, disc = 0;
  for (const r of RECS) for (const x of r.hours) if (pick(r, x.h)) { q += x.q; a += x.a; disc += x.d; }
  return { q, a, disc };
}

// ---------------------------------------------------------------- DuckDB と画面の集計
let c: DuckDBConnection;
const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
async function load(ds: Dataset) {
  const f = ds.facts;
  await c.run('DROP TABLE IF EXISTS facts');
  await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
  const rows = [...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`);
  for (let i = 0; i < rows.length; i += 2000) await c.run(`INSERT INTO facts VALUES ${rows.slice(i, i + 2000).join(',')}`);
}
const view = (ds: Dataset, p: Partial<View>): View => ({ ...initialView, period: 'all', from: 0, to: ds.dates.length - 1, ...p });
const table = async (ds: Dataset, p: Partial<View>): Promise<TableData> => { const v = view(ds, p); return shapeTable(ds, v, await q(tableSql(ds, v)) as never); };
const sumCols = (t: TableData) => { const s = [0, 0, 0]; for (const k of t.colKeys) { const x = t.totCol.get(k); if (x) { s[0] += x[0]; s[1] += x[1]; s[2] += x[2]; } } return s; };
const sumRows = (t: TableData) => { const s = [0, 0, 0]; for (const r of t.rows) { s[0] += r.t[0]; s[1] += r.t[1]; s[2] += r.t[2]; } return s; };
const near = (x: number, y: number) => expect(Math.abs(x - y)).toBeLessThan(1e-6);

const ALL = expectSum(() => true);
let ds: Dataset;
beforeAll(async () => {
  c = await (await DuckDBInstance.create(':memory:')).connect();
  ds = buildDataset(RECS, ['手で作った明細.csv']);
  await load(ds);
});

describe('手で作った明細の正解（前提の確かめ）', () => {
  it('返品が入り、記録の無い店×日がある', () => {
    expect(RECS.some((r) => r.hours.some((x) => x.q < 0))).toBe(true);
    expect(RECS.filter((r) => r.store === '03' && (r.ymd === '2025-12-05' || r.ymd === '2025-12-06'))).toHaveLength(0);
    expect(ALL.q).toBeGreaterThan(0);
  });
});

describe('不変条件', () => {
  it('I01 店舗の列を足すと全体。全体は明細の合計と同じ', async () => {
    const t = await table(ds, { axis: 'store' });
    const s = sumCols(t);
    expect([s[0], s[1], s[2]]).toEqual([ALL.q, ALL.a, ALL.disc]);
    expect([t.tot[0], t.tot[1], t.tot[2]]).toEqual([ALL.q, ALL.a, ALL.disc]);
    for (const [si, st] of STORES.entries()) {
      const e = expectSum((r) => r.store === st);
      expect(t.totCol.get(si)?.[1] ?? 0).toBe(e.a);
    }
  });
  it('I02 時間帯の列を足すと全体。時台ごとも明細と同じ', async () => {
    const t = await table(ds, { axis: 'hour' });
    expect(sumCols(t)).toEqual([ALL.q, ALL.a, ALL.disc]);
    for (const h of HOURS) expect(t.totCol.get(h)?.[1]).toBe(expectSum((_, hh) => hh === h).a);
  });
  it('I02b 日別の列を足すと全体。記録の無い店×日は 0 として足される', async () => {
    const t = await table(ds, { axis: 'date' });
    expect(sumCols(t)).toEqual([ALL.q, ALL.a, ALL.disc]);
    const d5 = ds.dates.findIndex((x) => x.ymd === '2025-12-05');
    expect(t.totCol.get(d5)?.[1]).toBe(expectSum((r) => r.ymd === '2025-12-05').a);
  });
  it('I03 部門の行を足すと全体。部門に入ると、ラインの行の合計は部門の行と同じ', async () => {
    const top = await table(ds, { axis: 'store' });
    expect(sumRows(top)).toEqual([ALL.q, ALL.a, ALL.disc]);
    for (const r of top.rows) {
      const kid = await table(ds, { axis: 'store', path: [r.id] });
      expect(sumRows(kid)).toEqual([r.t[0], r.t[1], r.t[2]]);
      expect(r.t[1]).toBe(expectSum((x) => x.dept[0] === ds.levels[0][r.id][2]).a);
    }
  });
  it('I03b 値引（税抜）は部門の税率で直した値の和', async () => {
    const top = await table(ds, { axis: 'store' });
    const fruit = top.rows.find((r) => ds.levels[0][r.id][2] === '61')!, flower = top.rows.find((r) => ds.levels[0][r.id][2] === '71')!;
    near(fruit.t[3], expectSum((r) => r.dept === FRUIT).disc / 1.08);
    near(flower.t[3], expectSum((r) => r.dept === FLOWER).disc / 1.1);
  });
  it('I05 単品をまとめても、クラス・部門・全体の数字は変わらない。まとめた単品は中の商品の和', async () => {
    const c0 = ds.levels[2].findIndex((x) => x[2] === '6112');
    const g = applyGroups(ds, [{ name: 'みかんネット', cls: clsKey(ds, c0), items: [itemKey('みかん', '1002'), itemKey('山北みかん', '1003')] }]);
    await load(g);
    const top = await table(g, { axis: 'hour' });
    expect(sumCols(top)).toEqual([ALL.q, ALL.a, ALL.disc]);
    const path = [ds.levels[1][ds.levels[2][c0][1]][1], ds.levels[2][c0][1], c0];
    const items = await table(g, { axis: 'hour', path });
    const net = items.rows.find((r) => g.levels[3][r.id][0] === 'みかんネット')!;
    const e = expectSum((r) => r.item[0] === '1002' || r.item[0] === '1003');
    expect([net.t[0], net.t[1]]).toEqual([e.q, e.a]);
    expect(items.rows).toHaveLength(1);
    await load(ds);
  });
  it('I06 同じ明細を取り込み直しても、数字は変わらない（期間ごと差し替え）', async () => {
    const cover = STORES.map((s) => ({ store: s, from: DAYS[0], to: DAYS[DAYS.length - 1], file: 'again.csv', h0: 9, h1: 12 }));
    const { ds: again, audit } = appendWithAudit(ds, RECS, ['again.csv'], cover);
    expect(audit.before).toBe(audit.after);
    expect(audit.replacedDays).toBe(STORES.length * DAYS.length - 2);
    await load(again);
    const t = await table(again, { axis: 'store' });
    expect([t.tot[0], t.tot[1], t.tot[2]]).toEqual([ALL.q, ALL.a, ALL.disc]);
    await load(ds);
  });
  it('I07 明細の並び順を変えても、数字は変わらない', async () => {
    const rev = buildDataset([...RECS].reverse(), ['逆順.csv']);
    await load(rev);
    const t = await table(rev, { axis: 'hour' });
    expect(sumCols(t)).toEqual([ALL.q, ALL.a, ALL.disc]);
    await load(ds);
  });
  it('I08 時間帯を絞ると、その時台だけの和（列が時間帯でも店舗でも同じ）', async () => {
    const e = expectSum((_, h) => h >= 10 && h <= 11);
    const a = await table(ds, { axis: 'hour', h1: 10, h2: 11 }), b = await table(ds, { axis: 'store', h1: 10, h2: 11 });
    expect([a.tot[0], a.tot[1]]).toEqual([e.q, e.a]);
    expect([b.tot[0], b.tot[1]]).toEqual([e.q, e.a]);
  });
  it('I09 構成比：マイナスの無い部門どうしは足して 100%。マイナスを含む階層では出さない', async () => {
    const top = await table(ds, { axis: 'store' });
    const parts = top.rows.map((r) => r.t[1]);
    const sum = parts.reduce((s, x) => s + (share(x, parts).v ?? NaN), 0);
    near(sum, 1);
    // りんご類（返品を含む商品）の店×時台の値を並べると、マイナスを含む → 構成比は出さない
    const t = await table(ds, { axis: 'hour', path: [0, 0, 0], store: 0, period: `d:${ds.dates.findIndex((x) => x.ymd === '2025-12-03')}` });
    const row = t.rows[0];
    const hv = HOURS.map((h) => row.c.get(h)?.[1] ?? 0);
    expect(hv.some((x) => x < 0)).toBe(true);
    expect(share(hv[0], hv).v).toBeNull();
    expect(shareBy(hv[0], hv.reduce((s, x) => s + x, 0), false).why).toBe('neg-part');
  });
});
