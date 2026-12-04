// グラフと内訳パネルの範囲（どの項目を・どの店・日・時間で見るか）と、その集計
import type { Dataset } from '../data/importer';
import { LCOL } from '../state/store';
import { zero, addTo, type Cell } from './agg';

/** 項目：[階層, 番号]。[-1, 0] は全部門 */
export type Node = [number, number];
export const ROOT: Node = [-1, 0];
/** hours は時刻の値（例：9 は 9時台） */
export type Scope = { node: Node; store: number; dates: number[]; hours: number[] };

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
    const [l, id] = e.split(':').map(Number);
    if (!LCOL[l]) continue;
    if (keep && coversNode(ds, [l, id], keep)) continue;
    out.push(`${LCOL[l]} <> ${id | 0}`);
  }
  return out;
}

const SUMS = 'sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a, sum(disc)::DOUBLE AS disc, sum(disc_ex)::DOUBLE AS dx';
const inList = (xs: number[]) => `(${xs.map((x) => x | 0).join(',') || -1})`;
const storeW = (s: number) => (s >= 0 ? [`store = ${s | 0}`] : []);

/** 内訳の階層（商品なら商品そのもの） */
export const kidLevel = (n: Node) => Math.min(n[0] + 1, 3);

export function panelSql(ds: Dataset, sc: Scope, pdates: number[], ex: string[]) {
  const kc = LCOL[kidLevel(sc.node)];
  const nw = [...storeW(sc.store), ...nodeWhere(sc.node), ...exWhere(ds, ex, sc.node)];
  const par = parentOf(ds, sc.node);
  const pc = nodeWhere(par)[0] || 'TRUE';
  return {
    kidsH: `SELECT ${kc} AS k, h AS x, ${SUMS} FROM facts WHERE ${['d IN ' + inList(sc.dates), ...nw].join(' AND ')} GROUP BY 1, 2`,
    kidsD: `SELECT ${kc} AS k, d AS x, ${SUMS} FROM facts WHERE ${['d IN ' + inList(pdates), 'h IN ' + inList(sc.hours), ...nw].join(' AND ')} GROUP BY 1, 2`,
    tot: `SELECT sum(q) FILTER (WHERE ${pc})::DOUBLE AS pq, sum(a) FILTER (WHERE ${pc})::DOUBLE AS pa, sum(disc) FILTER (WHERE ${pc})::DOUBLE AS pd, sum(disc_ex) FILTER (WHERE ${pc})::DOUBLE AS px, ${SUMS}
      FROM facts WHERE ${['d IN ' + inList(sc.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...exWhere(ds, ex, sc.node)].join(' AND ')}`,
  };
}

/** 項目の時間別（自分と、一つ下の階層ごと） */
export function nodeHoursSql(ds: Dataset, n: Node, sc: Scope, ex: string[]) {
  const w = ['d IN ' + inList(sc.dates), ...storeW(sc.store), ...nodeWhere(n), ...exWhere(ds, ex, n)];
  return `SELECT ${LCOL[kidLevel(n)]} AS k, h AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 同じ階層の項目それぞれの合計（今の範囲） */
export function siblingSql(ds: Dataset, n: Node, sc: Scope, mi: number, ex: string[]) {
  const par = parentOf(ds, n);
  const w = ['d IN ' + inList(sc.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(par), ...exWhere(ds, ex, n)];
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
  };
}

/** 累積が t に届いた位置 */
export function reach(arr: number[], t: number): number | null {
  const T = arr.reduce((a, b) => a + b, 0);
  if (!T) return null;
  let s = 0;
  for (let k = 0; k < arr.length; k++) { s += arr[k]; if (s / T >= t) return k; }
  return arr.length - 1;
}

/** ツリーマップの配置（squarify） */
export type Tile<T> = T & { a: number; x: number; y: number; w: number; h: number };
export function squarify<T extends { a: number }>(items: T[], x: number, y: number, w: number, h: number): Tile<T>[] {
  const out: Tile<T>[] = [];
  let rest = items.slice();
  while (rest.length && w > 0 && h > 0) {
    const sh = Math.min(w, h);
    let row: T[] = [], best = Infinity, i = 0;
    while (i < rest.length) {
      const r = [...row, rest[i]], sm = r.reduce((s, b) => s + b.a, 0), mx = Math.max(...r.map((v) => v.a)), mn = Math.min(...r.map((v) => v.a));
      const worst = Math.max((sh * sh * mx) / (sm * sm), (sm * sm) / (sh * sh * mn));
      if (worst > best) break;
      best = worst; row = r; i++;
    }
    const sm = row.reduce((s, b) => s + b.a, 0);
    if (w >= h) { const cw = sm / h; let cy = y; row.forEach((v) => { const ch = v.a / cw; out.push({ ...v, x, y: cy, w: cw, h: ch }); cy += ch; }); x += cw; w -= cw; }
    else { const rh = sm / w; let cx = x; row.forEach((v) => { const c2 = v.a / rh; out.push({ ...v, x: cx, y, w: c2, h: rh }); cx += c2; }); y += rh; h -= rh; }
    rest = rest.slice(row.length);
  }
  return out;
}

/** 日×時台の合計（日×時間帯の表・プレビュー） */
export function matrixSql(ds: Dataset, n: Node, sc: Scope, ex: string[]) {
  const w = ['d IN ' + inList(sc.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(n), ...exWhere(ds, ex, n)];
  return `SELECT d, h AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 店が開いていた日（その店の販売があった日） */
export const openDaysSql = (st: number, dates: number[]) => `SELECT DISTINCT d FROM facts WHERE store = ${st | 0} AND d IN ${inList(dates)}`;

/** 項目の中の商品ランキング（上位 limit 件と全件数） */
export function itemRankSql(ds: Dataset, n: Node, sc: Scope, ex: string[], limit = 6) {
  const w = ['d IN ' + inList(sc.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(n), ...exWhere(ds, ex, n)];
  return `SELECT item AS k, sum(a)::DOUBLE AS v, count(*) OVER () AS n FROM facts WHERE ${w.join(' AND ')} GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit | 0}`;
}

/** 商品のいちばん売れた店 */
export const itemTopStoreSql = (item: number, dates: number[]) =>
  `SELECT store, sum(a)::DOUBLE AS v FROM facts WHERE item = ${item | 0} AND d IN ${inList(dates)} GROUP BY 1 ORDER BY 2 DESC LIMIT 1`;
