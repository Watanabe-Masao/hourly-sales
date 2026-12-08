// マイナス（返品などで差し引きマイナス）の扱い：量は差し引きのまま、形（割合・累積）はマイナスを含めば出さない。
// 最終販売は、表・詳細・売り切れで同じ「時台の差し引き数量がプラス」
import { selDates } from '../lib/datesel';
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
import { panelSql } from '../lib/scope';
import { abcOf } from '../lib/abc';
import { exKey } from '../lib/sql';
import { fillLast } from '../lib/lastsale';
import { shapeTable, tableSql, metricVal } from '../lib/agg';
import { soCalc } from '../lib/stockout';
import { unitPrice } from '../lib/net';

describe('形（割合・累積）はマイナスを含めば出さない', () => {
  it('レビューの例：時台 100・−50・80（差し引き 130）。0 に置きかえると 180 で割ってしまう', () => {
    const v = [100, -50, 80];
    expect(v.reduce((a, b) => a + b, 0)).toBe(130);
    expect(shapeOk(v)).toBe(false);
    expect(reach(v, 0.5)).toBeNull();
    expect(marksOf(v, v).at.size).toBe(0);
    expect(marksOf(v, v).last).toBe(2); // 最後に売れた時台は出す（プラスの最後）
    expect(halfOf(v, [9, 10, 11])).toBe('対象外');
  });
  it('マイナスが無ければ今までどおり', () => {
    expect(reach([10, 30, 40, 20], 0.5)).toBe(2);
    expect([...marksOf([10, 30, 40, 20], [10, 30, 40, 20]).at.entries()]).toEqual([[1, [30]], [2, [50, 80]]]);
    expect(halfOf([10, 30, 40, 20], [9, 10, 11, 12])).toBe('11時台');
    expect(reach([0, 0], 0.5)).toBeNull();
  });
  it('割合：分母がプラスで、分子がマイナスでないときだけ', () => {
    expect(shareOk(30, 100, true)).toBeCloseTo(0.3);
    expect([shareOk(-5, 100, true), shareOk(5, 0, true), shareOk(5, -10, true)]).toEqual([null, null, null]);
    // 分母を作る項目にマイナスがあれば、分子・分母がプラスでも出さない（A 100円・B −50円：合計 50円で A は 200% になる）
    expect(shareOk(100, 50, false)).toBeNull();
    expect(shareOk(30, 50, false)).toBeNull(); // 100% 未満でも、分母が差し引きなので出さない
    expect(shareOk(100, 50, true)).toBeNull(); // 念のため、分子が分母を超えれば出さない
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
  it('T66-05 同じ対象なら、表の階層によらず最終販売は同じ（商品の一覧の合計行＝クラスの行）', async () => {
    await load(raw);
    const run = async (v: typeof initialView) => fillLast(v, shapeTable(raw, v, await q(tableSql(raw, v)) as never), (await q(lastRowsSql(raw, v))).map((x) => ({ id: Number(x.id), sd: Number(x.sd), hx: x.hx == null ? null : Number(x.hx), ha: x.ha == null ? null : Number(x.ha) })));
    const items = await run({ ...initialView, path: [0, 0, 0], metric: 'l' });
    const cls = await run({ ...initialView, path: [0, 0], metric: 'l' });
    expect(items.tot.l).toBe(10);
    expect(cls.rows[0].t.l).toBe(10);
    expect(items.rows.find((r) => ds3(r.id) === 'A')!.t.l).toBe(18); // 商品の行は商品の決まりのまま
    // T66-07 外すと変わる：B を外せば、合計行も 18時台
    const ex = await run({ ...initialView, path: [0, 0, 0], metric: 'l', ex: [exKey(3, raw.levels[3].findIndex((l) => l[2] === 'B'))] });
    expect(ex.tot.l).toBe(18);
  });
  const ds3 = (id: number) => raw.levels[3][id][2];
  it('まとめた単品（A と B をまとめる）でも同じ決まり。売れた日の数も同じ決まりで数える', async () => {
    const g = applyGroups(raw, [{ name: 'AB', cls: '61/611/6111', items: ['A|商品A', 'B|商品B'] }]);
    await load(g);
    const rows = await q(lastRowsSql(g, { ...initialView, flat: 3, metric: 'l' }));
    expect(rows[0].hx).toBe(10);
    expect(await q(itemDaysSql(g, 0, [0], null, { ex: [], sel: NOSEL }))).toEqual([{ k: g.groups![0].id, n: 1 }]);
  });
});

describe('PR #66 レビューの追加の確かめ', () => {
  it('T66-02 すべてマイナスの並び：形は出さず、最後に売れた時台も無い', () => {
    expect(reach([-1, -2], 0.5)).toBeNull();
    expect(marksOf([-1, -2], [-1, -2])).toEqual({ at: new Map(), last: -1 });
  });
  it('T66-06 × は数量で決める。金額・数量を切り替えても動かない', () => {
    // 20時台：数量 +1 だが金額は値引で 0（金額で決めると 19時台になってしまう）
    const qty = [3, 2, 1], amt = [300, 200, 0];
    expect(marksOf(amt, qty).last).toBe(2);
    expect(marksOf(qty, qty).last).toBe(2);
  });
  it('T66-12 ABC：0円以下の商品は対象外として数える。同じ金額の並びは毎回同じ', () => {
    const r = abcOf([{ id: 3, v: 100 }, { id: 1, v: 100 }, { id: 2, v: -5 }, { id: 4, v: 0 }, { id: 5, v: 10 }]);
    expect([r.N, r.out]).toEqual([3, 2]);
    expect([...r.cls.keys()]).toEqual([1, 3, 5]);
    expect(r.N + r.out).toBe(5);
  });
});

describe('T66-04 構成比：分母を作る同じ階層の項目にマイナスがあれば出さない（SQL）', () => {
  // 部門の中に商品 A 100円・B −50円
  const r = (item: string, a: number): Rec => ({ store: '01', ymd: '2025-12-01', label: '12/1', dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: [item, '商品' + item], hours: [{ h: 10, q: a > 0 ? 1 : -1, a, d: 0 }] });
  const r2 = (a: number): Rec => ({ ...r('Z', a), dept: ['62', '野菜'], line: ['621', 'L2'], cls: ['6211', 'C2'] });
  const raw = buildDataset([r('A', 100), r('B', -50), r2(400)], ['t.csv']);
  let c: DuckDBConnection;
  const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
  beforeAll(async () => {
    c = await (await DuckDBInstance.create(':memory:')).connect();
    const f = raw.facts;
    await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
    await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
  });
  const tot = async (node: [number, number]) => (await q(panelSql(raw, { node, store: -1, sel: selDates(raw, [0]), hours: raw.hours }, [0], { ex: [], sel: NOSEL }).tot))[0];
  it('商品 A のクラス内の比率・全体比は出さない（B がマイナス）', async () => {
    const t = await tot([3, raw.levels[3].findIndex((l) => l[2] === 'A')]);
    expect([t.pa, t.pneg, t.aneg]).toEqual([50, 1, 1]);
    expect(shareOk(100, t.pa as number, !t.pneg)).toBeNull(); // 前は 200%
  });
  it('部門の全体比は出す（部門どうしにマイナスは無い。果物 50円・野菜 400円）', async () => {
    const t = await tot([0, raw.levels[0].findIndex((l) => l[2] === '61')]);
    expect(t.aneg).toBe(0);
    expect(shareOk(50, t.a as number, !t.aneg)).toBeCloseTo(50 / 450);
  });
});

describe('PR #66 第2回レビューの確かめ', () => {
  it('T66b-01 構成比の帯：みかん 100・りんご 80・いちご −50 は、構成比を出さない（前は 180 で割って 55.6%・44.4%）', () => {
    expect(shapeOk([100, 80, -50])).toBe(false);
    expect(shapeOk([100, 80])).toBe(true);
  });
  it('T66b-02 日ごとの柱：マイナスの項目がある日だけ分けない', () => {
    const days = [[100, 80], [100, -10], [0, 0]];
    expect(days.map((d) => shapeOk(d) || !d.some((x) => x < 0))).toEqual([true, false, true]);
  });
  it('T66b-04 合計行の最終販売が来なければ、行の最大で代わりに求めない（出さない）', () => {
    const v = { ...initialView, metric: 'l' as const };
    const t = { rows: [{ id: 1, ex: null, t: [1, 100, 0, 0], c: new Map() }], colKeys: [], tot: [1, 100, 0, 0], totCol: new Map() } as never;
    const r = fillLast(v, t, [{ id: 1, sd: 0, hx: 18, ha: 18 }]) as unknown as { tot: { l?: number }; rows: { t: { l?: number } }[] };
    expect(r.rows[0].t.l).toBe(18);
    expect(r.tot.l).toBeUndefined();
  });
  it('T66b-07 推定の単価：分子と分母を同じ時台（数量がプラスの時台）でそろえる', () => {
    // 10時台 10点 1,000円・11時台 −3点 −300円・12時台 5点 500円。前は 1,200円 ÷ 15点 ＝ 80円
    const day = new Map([[1, [[10, 1000], [-3, -300], [5, 500], [0, 0], [0, 0], [0, 0]] as [number, number][]]]);
    const prof = new Map([[1, [10, 10, 10, 10, 10, 10]]]);
    const [r] = soCalc(day, prof, 5, [10, 11, 12, 13, 14, 15]);
    expect(r.q).toBe(15);
    expect(r.yen / r.ex).toBeCloseTo(100);
  });
  it('単価：数量が 0 以下・金額がマイナスなら出さない。表の単価も同じ関数', () => {
    expect([unitPrice(2, 300), unitPrice(0, 300), unitPrice(-1, -150), unitPrice(1, -50)]).toEqual([150, null, null, null]);
    expect(metricVal([1, -50, 0, 0], 'p')).toBeNull();
  });
});

describe('T66b-03 内訳を選んだときの全体比：ほかの親の下の内訳にマイナスがあれば出さない（SQL）', () => {
  // クラスA（A1 60円・A2 40円）、クラスB（B1 150円・B2 −50円）。全体 200円
  const r = (cls: string, item: string, a: number): Rec => ({ store: '01', ymd: '2025-12-01', label: '12/1', dept: ['61', '果物'], line: ['611', 'L'], cls: [cls, 'クラス' + cls], item: [item, item], hours: [{ h: 10, q: a > 0 ? 1 : -1, a, d: 0 }] });
  const raw = buildDataset([r('A', 'A1', 60), r('A', 'A2', 40), r('B', 'B1', 150), r('B', 'B2', -50)], ['t.csv']);
  let c: DuckDBConnection;
  const q = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJS().map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
  beforeAll(async () => {
    c = await (await DuckDBInstance.create(':memory:')).connect();
    const f = raw.facts;
    await c.run('CREATE TABLE facts (store SMALLINT, d SMALLINT, dept INTEGER, line INTEGER, cls INTEGER, item INTEGER, h TINYINT, q INTEGER, a DOUBLE, disc DOUBLE, disc_ex DOUBLE)');
    await c.run(`INSERT INTO facts VALUES ${[...f.a].map((_, i) => `(${f.store[i]},${f.d[i]},${f.dept[i]},${f.line[i]},${f.cls[i]},${f.item[i]},${f.h[i]},${f.q[i]},${f.a[i]},${f.disc[i]},${f.discEx[i]})`).join(',')}`);
  });
  it('クラスA を開いて A1 を選ぶ：クラスA 内の比率は 60%、A1 の全体比は出さない、クラスA の全体比は 50%', async () => {
    const A = raw.levels[2].findIndex((l) => l[2] === 'A');
    const [t] = await q(panelSql(raw, { node: [2, A], store: -1, sel: selDates(raw, [0]), hours: raw.hours }, [0], { ex: [], sel: NOSEL }).tot);
    expect([t.a, t.aneg, t.kneg]).toEqual([200, 0, 1]);
    expect(shareOk(60, 100, true)).toBeCloseTo(0.6);          // クラスA の中（A1・A2 にマイナスは無い）
    expect(shareOk(60, t.a as number, !t.kneg)).toBeNull();   // A1 の全体比：商品どうしでは B2 がマイナス
    expect(shareOk(100, t.a as number, !t.aneg)).toBeCloseTo(0.5); // クラスA の全体比：クラスどうしにマイナスは無い
  });
});
