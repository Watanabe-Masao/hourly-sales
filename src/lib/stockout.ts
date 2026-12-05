// 売り切れの疑い：その日の閉店より2時間以上早く売れなくなった売れ筋
//  ・閉店＝店ごと・その日の、全商品のうち最後に売れた時台（23時台に売れていれば閉店は24時）
//  ・「あと約○点」＝ふだんの時間の売れ方（参照日）から見て、閉店までに売れたはずの数
import type { Dataset } from '../data/importer';
import { exWhere, nodeWhere, type Node } from './scope';

const inList = (xs: number[]) => `(${xs.map((x) => x | 0).join(',') || -1})`;

/** 閉店（日ごと）：その日に店で売れた最後の時台 */
export const closeSql = (st: number, dates: number[]) =>
  `SELECT d, max(h) AS c FROM (SELECT d, h FROM facts WHERE store = ${st | 0} AND d IN ${inList(dates)} GROUP BY d, h HAVING sum(q) > 0) GROUP BY d`;

/** 商品×時台の販売数（範囲の項目の中だけ、外した項目は除く） */
export function itemHoursSql(ds: Dataset, st: number, dates: number[], scope: Node | null, ex: string[]) {
  const w = [`store = ${st | 0}`, `d IN ${inList(dates)}`, ...(scope ? nodeWhere(scope) : []), ...exWhere(ds, ex, scope ?? undefined)];
  return `SELECT item AS k, h AS x, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 1商品の日×時台の販売数（日別推移用） */
export const itemTrendSql = (st: number, item: number, dates: number[]) =>
  `SELECT d, h AS x, sum(q)::DOUBLE AS q FROM facts WHERE store = ${st | 0} AND item = ${item | 0} AND d IN ${inList(dates)} GROUP BY 1, 2`;

/** 店×日の金額（最初に開く店と日を決める） */
export const storeDaySql = (dates: number[]) => `SELECT store, d, sum(a)::DOUBLE AS a FROM facts WHERE d IN ${inList(dates)} GROUP BY 1, 2`;

/** 参照日：期間の他の日が4日以上あればそれ、なければ前後7日 */
export function refDates(pdates: number[], d: number, nDates: number): number[] {
  const pd = pdates.filter((x) => x !== d);
  if (pd.length >= 4) return pd;
  const out: number[] = [];
  for (let x = d - 7; x <= d + 7; x++) if (x !== d && x >= 0 && x < nDates) out.push(x);
  return out;
}

/** 日別推移に並べる日：期間が5日以上ならそれ、なければ選んだ日の前10日〜後3日 */
export function trendDates(pdates: number[], d: number, nDates: number): number[] {
  if (pdates.length >= 5) return pdates;
  const out: number[] = [];
  for (let x = d - 10; x <= d + 3; x++) if (x >= 0 && x < nDates) out.push(x);
  return out;
}

export type SoRow = { i: number; q: number; L: number; ex: number; yen: number; hq: number[] };

/**
 * 疑いのある商品を、取りこぼした金額の大きい順に（最大20件）。
 * day: 商品→時台ごとの [数量, 金額]、prof: 商品→参照日の時台ごとの数量、C: 閉店の時台（位置）。
 * 2時間の判定は時刻の値（hours）で比べる（売上のない時台が抜けていても時間の差がずれないように）
 */
export function soCalc(day: Map<number, [number, number][]>, prof: Map<number, number[]>, C: number, hours?: number[]): SoRow[] {
  const hv = (k: number) => (hours ? hours[k] : k);
  const res: SoRow[] = [];
  for (const [i, hs] of day) {
    let q = 0, a = 0, L = -1;
    const hq = hs.map(([x]) => x);
    hs.forEach(([x, y], k) => { a += y; if (x > 0) { q += x; L = k; } });
    const p = prof.get(i);
    if (!p || q < 10 || L < 0 || hv(C) - hv(L) < 2) continue;
    const pb = p.slice(0, L + 1).reduce((s, x) => s + x, 0);
    const pa = p.slice(L + 1, C + 1).reduce((s, x) => s + x, 0);
    if (pb < 10) continue;
    const ex = Math.min((q * pa) / pb, q * 2);
    if (ex >= 5) res.push({ i, q, L, ex, yen: (a / q) * ex, hq });
  }
  return res.sort((x, y) => y.yen - x.yen).slice(0, 20);
}

/** 時台の値（ds.hours）を位置に直す */
export const hourIndex = (ds: Dataset) => new Map(ds.hours.map((h, i) => [h, i]));

/** 期間まとめ用：店の、期間の日×商品×時台の販売数と金額 */
export function periodItemHoursSql(ds: Dataset, st: number, dates: number[], scope: Node | null, ex: string[]) {
  const w = [`store = ${st | 0}`, `d IN ${inList(dates)}`, ...(scope ? nodeWhere(scope) : []), ...exWhere(ds, ex, scope ?? undefined)];
  return `SELECT d, item AS k, h AS x, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3`;
}

export type SoSum = { i: number; days: number[]; ex: number; yen: number };

/**
 * 期間まとめ：日ごとに soCalc を回し、商品ごとに「疑いのあった日」を数える。
 * 参照日はその日を除く期間のほかの日（期間が5日以上のとき。refDates と同じ考え方）。
 * day: 日 → 商品 → 時台ごとの [数量, 金額]、close: 日 → 閉店の時台（位置）
 */
export function soSummary(days: Map<number, Map<number, [number, number][]>>, close: Map<number, number>, hours: number[]): SoSum[] {
  const NH = hours.length;
  const tot = new Map<number, number[]>();
  for (const m of days.values()) for (const [i, hs] of m) { let a = tot.get(i); if (!a) tot.set(i, (a = Array(NH).fill(0))); hs.forEach(([q], k) => { a![k] += q; }); }
  const out = new Map<number, SoSum>();
  for (const [d, m] of days) {
    const C = close.get(d);
    if (C == null) continue;
    const prof = new Map<number, number[]>();
    for (const [i, hs] of m) prof.set(i, tot.get(i)!.map((x, k) => x - hs[k][0]));
    for (const r of soCalc(m, prof, C, hours)) {
      let s = out.get(r.i);
      if (!s) out.set(r.i, (s = { i: r.i, days: [], ex: 0, yen: 0 }));
      s.days.push(d); s.ex += r.ex; s.yen += r.yen;
    }
  }
  return [...out.values()].sort((a, b) => b.days.length - a.days.length || b.yen - a.yen);
}
