// グラフと内訳パネルの範囲（どの項目を・どの店・日・時間で見るか）と、その集計
import { reachAt } from './metrics';
import type { DateSelection } from './datesel';
import type { Dataset } from '../data/importer';
import { LCOL, SUMS, inList, storeW, exNode } from './sql';
import { selWhere, type Cond } from './cond';
import { zero, addTo, type Cell } from './agg';
import { SD, sideConds, type Cmp } from './compare';

/** 項目：[階層, 番号]。[-1, 0] は全部門 */
export type Node = [number, number];
export const ROOT: Node = [-1, 0];
/** hours は時刻の値（例：9 は 9時台） */
/** 画面の範囲。日付は期間の正本（DateSelection）で持ち、日の番号の並びから期間の意味を推測しない（UI72c-02） */
export type Scope = { node: Node; store: number; sel: DateSelection; hours: number[] };
/** 範囲の取得できた日（SQL の d IN に使う） */
export const scDates = (sc: Scope) => sc.sel.dates;

export const sameNode = (a: Node, b: Node) => a[0] === b[0] && a[1] === b[1];
export const sameArr = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
export const nodeName = (ds: Dataset, n: Node) => (n[0] < 0 ? '全部門' : ds.levels[n[0]][n[1]][0]);
export const parentOf = (ds: Dataset, n: Node): Node => (n[0] <= 0 ? ROOT : [n[0] - 1, ds.levels[n[0]][n[1]][1]]);

/** 上の階層（全部門から順に。自分は含まない） */
export function ancestors(ds: Dataset, n: Node): Node[] {
  if (n[0] < 0) return [];
  const out: Node[] = [];
  let x = ds.levels[n[0]][n[1]][1];
  for (let l = n[0] - 1; l >= 0; l--) { out.unshift([l, x]); x = ds.levels[l][x][1]; }
  return [ROOT, ...out];
}

/** a が n 自身か、n の上の階層か */
export function coversNode(ds: Dataset, a: Node, n: Node): boolean {
  if (a[0] < 0) return true;
  if (n[0] < a[0]) return false;
  let x = n[1];
  for (let l = n[0]; l > a[0]; l--) x = ds.levels[l][x][1];
  return x === a[1];
}

/** 同じ親を持つ項目（部門ならすべての部門） */
export const siblings = (ds: Dataset, n: Node): number[] => {
  if (n[0] < 0) return [];
  const par = n[0] > 0 ? ds.levels[n[0]][n[1]][1] : null;
  return ds.levels[n[0]].map((_, i) => i).filter((i) => par == null || ds.levels[n[0]][i][1] === par);
};

export const nodeWhere = (n: Node): string[] => (n[0] < 0 ? [] : [`${LCOL[n[0]]} = ${n[1] | 0}`]);

/**
 * 集計から外す条件。どの集計にもこの関数で付ける（決まり）。
 * keep を指定すると、keep 自身とその上の階層の除外は無視する（外した行を開いても中身が見えるように） */
export function exWhere(ds: Dataset, ex: string[], keep?: Node): string[] {
  const out: string[] = [];
  for (const e of ex) {
    const [l, id] = exNode(e);
    if (!LCOL[l]) continue;
    if (keep && coversNode(ds, [l, id], keep)) continue;
    out.push(`${LCOL[l]} <> ${id | 0}`);
  }
  return out;
}

/** 集計の条件（絞り込み＋除外）。どの集計にもこれで付ける */
export const condWhere = (ds: Dataset, c: Cond, keep?: Node): string[] => [...selWhere(c.sel), ...exWhere(ds, c.ex, keep)];

/** 内訳の階層（商品なら商品そのもの） */
export const kidLevel = (n: Node) => Math.min(n[0] + 1, 3);

export function panelSql(ds: Dataset, sc: Scope, pdates: number[], c: Cond) {
  const kc = LCOL[kidLevel(sc.node)];
  const nw = [...storeW(sc.store), ...nodeWhere(sc.node), ...condWhere(ds, c, sc.node)];
  const par = parentOf(ds, sc.node);
  const pc = nodeWhere(par)[0] || 'TRUE';
  return {
    kidsH: `SELECT ${kc} AS k, h AS x, ${SUMS} FROM facts WHERE ${['d IN ' + inList(sc.sel.dates), ...nw].join(' AND ')} GROUP BY 1, 2`,
    kidsD: `SELECT ${kc} AS k, d AS x, ${SUMS} FROM facts WHERE ${['d IN ' + inList(pdates), 'h IN ' + inList(sc.hours), ...nw].join(' AND ')} GROUP BY 1, 2`,
    // 親・全体の合計と、構成比を出してよいか（同じ階層の項目に、金額がマイナスのものがあるか。lib/net.ts の shareOk）
    tot: `WITH f AS (SELECT * FROM facts WHERE ${['d IN ' + inList(sc.sel.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...condWhere(ds, c, sc.node)].join(' AND ')}),
      g AS (SELECT ${LCOL[Math.max(0, sc.node[0])]} AS k, bool_or(${pc}) AS ip, sum(a) AS v FROM f GROUP BY 1),
      gk AS (SELECT ${LCOL[kidLevel(sc.node)]} AS k, sum(a) AS v FROM f GROUP BY 1)
      SELECT sum(q) FILTER (WHERE ${pc})::DOUBLE AS pq, sum(a) FILTER (WHERE ${pc})::DOUBLE AS pa, sum(disc) FILTER (WHERE ${pc})::DOUBLE AS pd, sum(disc_ex) FILTER (WHERE ${pc})::DOUBLE AS px, ${SUMS},
        (SELECT count(*) FILTER (WHERE ip AND v < 0) FROM g)::INTEGER AS pneg, (SELECT count(*) FILTER (WHERE v < 0) FROM g)::INTEGER AS aneg,
        (SELECT count(*) FILTER (WHERE v < 0) FROM gk)::INTEGER AS kneg
      FROM f`,
  };
}

/** 項目の時間別（自分と、一つ下の階層ごと） */
export function nodeHoursSql(ds: Dataset, n: Node, sc: Scope, c: Cond) {
  const w = ['d IN ' + inList(sc.sel.dates), ...storeW(sc.store), ...nodeWhere(n), ...condWhere(ds, c, n)];
  return `SELECT ${LCOL[kidLevel(n)]} AS k, h AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 同じ階層の項目それぞれの合計（今の範囲） */
export function siblingSql(ds: Dataset, n: Node, sc: Scope, mi: number, c: Cond) {
  const par = parentOf(ds, n);
  const w = ['d IN ' + inList(sc.sel.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(par), ...condWhere(ds, c, n)];
  return `SELECT ${LCOL[n[0]]} AS k, sum(${mi ? 'a' : 'q'})::DOUBLE AS v FROM facts WHERE ${w.join(' AND ')} GROUP BY 1`;
}

export type Row = { k: number; x: number; q: number; a: number; disc: number; dx: number };
const cellOf = (r: Row): Cell => [r.q, r.a, r.disc, r.dx];

export type PanelData = {
  CL: number;
  /** 内訳ごとの時間別（ds.hours の並び） */
  kidsH: Map<number, Cell[]>;
  /** 内訳ごとの日別（ds.dates の並び） */
  kidsD: Map<number, Cell[]>;
  byH: Cell[]; byD: Cell[];
  cell: Cell; parT: Cell; allT: Cell;
  /** 親の中・全体の中で、同じ階層の項目に金額のマイナスが無い（＝構成比を出してよい） */ parOk: boolean; allOk: boolean;
  /** 全体の中で、1つ下の階層（内訳）の項目に金額のマイナスが無い（内訳を選んだときの全体比。ほかの親の下の項目も見る） */ kidAllOk: boolean;
};

/** 時間別の行を、項目ごとの配列にする */
export function byKid(ds: Dataset, rows: Row[], axis: 'h' | 'd'): Map<number, Cell[]> {
  const len = axis === 'h' ? ds.hours.length : ds.dates.length;
  const hi = new Map(ds.hours.map((h, i) => [h, i]));
  const m = new Map<number, Cell[]>();
  for (const r of rows) {
    const k = Number(r.k), i = axis === 'h' ? hi.get(Number(r.x)) : Number(r.x);
    if (i == null) continue;
    let a = m.get(k);
    if (!a) m.set(k, (a = Array.from({ length: len }, zero)));
    addTo(a[i], cellOf(r));
  }
  return m;
}

export const sumArrays = (m: Map<number, Cell[]>, len: number): Cell[] => {
  const out = Array.from({ length: len }, zero);
  for (const a of m.values()) a.forEach((c, i) => addTo(out[i], c));
  return out;
};

/** 選んだ位置だけを足す */
export const sumAt = (arr: Cell[], idx: Iterable<number>): Cell => { const t = zero(); for (const i of idx) if (arr[i]) addTo(t, arr[i]); return t; };

export function shapePanel(ds: Dataset, sc: Scope, kh: Row[], kd: Row[], tot: Record<string, number>): PanelData {
  const kidsH = byKid(ds, kh, 'h'), kidsD = byKid(ds, kd, 'd');
  const byH = sumArrays(kidsH, ds.hours.length), byD = sumArrays(kidsD, ds.dates.length);
  const hset = new Set(sc.hours);
  const cell = sumAt(byH, ds.hours.map((h, i) => (hset.has(h) ? i : -1)).filter((i) => i >= 0));
  const n = (x: unknown) => Number(x) || 0;
  return {
    CL: kidLevel(sc.node), kidsH, kidsD, byH, byD, cell,
    parT: [n(tot.pq), n(tot.pa), n(tot.pd), n(tot.px)],
    allT: [n(tot.q), n(tot.a), n(tot.disc), n(tot.dx)],
    parOk: !n(tot.pneg), allOk: !n(tot.aneg), kidAllOk: !n(tot.kneg),
  };
}

/** 累積が t に届いた位置。正本は metrics.ts の reachAt（マイナスを含む並び・合計が 0 の並びは出さない） */
export const reach = (arr: number[], t: number): number | null => reachAt(arr, t);

/** 日×時台の合計（日×時間帯の表・プレビュー） */
export function matrixSql(ds: Dataset, n: Node, sc: Scope, c: Cond) {
  const w = ['d IN ' + inList(sc.sel.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(n), ...condWhere(ds, c, n)];
  return `SELECT d, h AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 項目の中の商品ランキング（上位 limit 件と全件数） */
export function itemRankSql(ds: Dataset, n: Node, sc: Scope, c: Cond, limit = 6) {
  const w = ['d IN ' + inList(sc.sel.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(n), ...condWhere(ds, c, n)];
  return `SELECT item AS k, sum(a)::DOUBLE AS v, count(*) OVER () AS n FROM facts WHERE ${w.join(' AND ')} GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit | 0}`;
}

/** 商品のいちばん売れた店 */
export const itemTopStoreSql = (item: number, dates: number[]) =>
  `SELECT store, sum(a)::DOUBLE AS v FROM facts WHERE item = ${item | 0} AND d IN ${inList(dates)} GROUP BY 1 ORDER BY 2 DESC LIMIT 1`;

/**
 * 並べる片方の条件（絞り込み・除外）。表もグラフも、並べる集計はこれだけで条件を作る（UI71c-01）。
 * 条件の分け方は lib/compare.ts の sideConds（絞り込みは基準だけ、除外は両方）。除外は、その側の項目とその上の除外を無視する
 */
export function sideWhere(ds: Dataset, cmp: Cmp, c: Cond, n: Node, side: 'cur' | 'base'): string[] {
  const cc = sideConds(cmp, c);
  return [...nodeWhere(n), ...condWhere(ds, side === 'cur' ? cc.cur : cc.base, n)];
}

/** 並べる片方の日ごとの合計（日・週・月に並べるとき。条件は時台ごとと同じ） */
export function sideDaysSql(ds: Dataset, cmp: Cmp, n: Node, sds: number[], hours: number[], c: Cond, side: 'cur' | 'base') {
  const w = [`(store * ${SD} + d) IN ${inList(sds.length ? sds : [-1])}`, 'h IN ' + inList(hours.length ? hours : [-1]), ...sideWhere(ds, cmp, c, n, side)];
  return `SELECT d AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1`;
}

/** 並べる片方の時台ごとの合計（店×日の組・項目・時間帯・条件）。lib/compare.ts の cmpSides で作った組を渡す */
export function sideHoursSql(ds: Dataset, cmp: Cmp, n: Node, sds: number[], hours: number[], c: Cond, side: 'cur' | 'base') {
  const w = [`(store * ${SD} + d) IN ${inList(sds.length ? sds : [-1])}`, 'h IN ' + inList(hours.length ? hours : [-1]), ...sideWhere(ds, cmp, c, n, side)];
  return `SELECT h AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1`;
}
