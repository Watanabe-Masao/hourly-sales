// 売り切れの疑い：その日の「店全体の最終販売」より2時間以上早く売れなくなった売れ筋
//  ・店全体の最終販売＝店ごと・その日の、全商品のうち最後に売れた時台。営業時間ではないので「閉店」とは呼ばない
//  ・「あと約○点」＝ふだんの時間の売れ方（参照日）から見て、店全体の最終販売までに売れたはずの数
//  ・コードの C / close は、この「店全体の最終販売の時台」のこと
import type { Dataset } from '../data/importer';
import { condWhere, nodeWhere, type Node } from './scope';
import type { Cond } from './cond';
import { inList } from './sql';


/** 店全体の最終販売（日ごと）：その日に店で売れた最後の時台。売上の無い日は行が無い（＝記録なし） */
export const closeSql = (st: number, dates: number[]) =>
  `SELECT d, max(h) AS c FROM (SELECT d, h FROM facts WHERE store = ${st | 0} AND d IN ${inList(dates)} GROUP BY d, h HAVING sum(q) > 0) GROUP BY d`;

/** 商品ごとの、販売のあった日数（推定に使えた参照日数を出すため）。売れた＝その時台の差し引き数量がプラス（lib/lastsale.ts と同じ） */
export function itemDaysSql(ds: Dataset, st: number, dates: number[], scope: Node | null, c: Cond) {
  const w = [`store = ${st | 0}`, `d IN ${inList(dates)}`, ...(scope ? nodeWhere(scope) : []), ...condWhere(ds, c, scope ?? undefined)];
  return `SELECT k, count(DISTINCT d)::INTEGER AS n FROM (SELECT item AS k, d, h FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3 HAVING sum(q) > 0) GROUP BY 1`;
}

/** 商品×時台の販売数（範囲の項目の中だけ、外した項目は除く） */
export function itemHoursSql(ds: Dataset, st: number, dates: number[], scope: Node | null, c: Cond) {
  const w = [`store = ${st | 0}`, `d IN ${inList(dates)}`, ...(scope ? nodeWhere(scope) : []), ...condWhere(ds, c, scope ?? undefined)];
  return `SELECT item AS k, h AS x, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 1商品の日×時台の販売数（日別推移用） */
export const itemTrendSql = (st: number, item: number, dates: number[]) =>
  `SELECT d, h AS x, sum(q)::DOUBLE AS q FROM facts WHERE store = ${st | 0} AND item = ${item | 0} AND d IN ${inList(dates)} GROUP BY 1, 2`;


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

export type SoRow = { i: number; q: number; L: number; ex: number; yen: number; hq: number[]; ref?: number };

/**
 * 疑いのある商品を、取りこぼした金額の大きい順に（limit 件まで。期間まとめは全部数えてから絞るので limit なし）。
 * refN: 商品→推定に使えた参照日数（その商品の販売があった参照日の数）
 * day: 商品→時台ごとの [数量, 金額]、prof: 商品→参照日の時台ごとの数量、C: 店全体の最終販売の時台（位置）。
 * 2時間の判定は時刻の値（hours）で比べる（売上のない時台が抜けていても時間の差がずれないように）
 */
export function soCalc(day: Map<number, [number, number][]>, prof: Map<number, number[]>, C: number, hours?: number[], limit = 20, refN?: Map<number, number>): SoRow[] {
  const hv = (k: number) => (hours ? hours[k] : k);
  const res: SoRow[] = [];
  for (const [i, hs] of day) {
    // q：推定に使う数量（プラスの時台の数量の和。返品の時台を引くと「その日に売れた量」が小さく出て、推定が下がるため）。
    // 画面の実績の数量は差し引き（表と同じ）で、これとは別の数字（PR #66 レビュー R66-05）
    // a：推定の単価に使う金額。q と同じ時台（数量がプラスの時台）だけを足す（分子と分母の範囲をそろえる。PR #66 第2回レビュー 4節）
    let q = 0, a = 0, L = -1;
    const hq = hs.map(([x]) => x);
    hs.forEach(([x, y], k) => { if (x > 0) { q += x; a += y; L = k; } });
    const p = prof.get(i);
    if (!p || q < 10 || L < 0 || hv(C) - hv(L) < 2) continue;
    const pb = p.slice(0, L + 1).reduce((s, x) => s + x, 0);
    const pa = p.slice(L + 1, C + 1).reduce((s, x) => s + x, 0);
    if (pb < 10) continue;
    const ex = Math.min((q * pa) / pb, q * 2);
    if (ex >= 5) res.push({ i, q, L, ex, yen: (a / q) * ex, hq, ref: refN?.get(i) });
  }
  return res.sort((x, y) => y.yen - x.yen).slice(0, limit);
}

/** 時台の値（ds.hours）を位置に直す */
export const hourIndex = (ds: Dataset) => new Map(ds.hours.map((h, i) => [h, i]));

/** 期間まとめ用：店の、期間の日×商品×時台の販売数と金額 */
export function periodItemHoursSql(ds: Dataset, st: number, dates: number[], scope: Node | null, c: Cond) {
  const w = [`store = ${st | 0}`, `d IN ${inList(dates)}`, ...(scope ? nodeWhere(scope) : []), ...condWhere(ds, c, scope ?? undefined)];
  return `SELECT d, item AS k, h AS x, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3`;
}

export type SoSum = { i: number; days: number[]; ex: number; yen: number; ref: number };

/**
 * 期間まとめ：日ごとに soCalc を（件数で切らずに）回し、商品ごとに「疑いのあった日」を数える。表示で絞るのは、数えたあと。
 * days は日付の順（最後がいちばん新しい日）。ref は推定に使えた参照日数（その商品の販売があった、ほかの日の数）
 * 参照日はその日を除く期間のほかの日（期間が5日以上のとき。refDates と同じ考え方）。
 * day: 日 → 商品 → 時台ごとの [数量, 金額]、close: 日 → 店全体の最終販売の時台（位置）
 */
export function soSummary(days: Map<number, Map<number, [number, number][]>>, close: Map<number, number>, hours: number[]): SoSum[] {
  const { rows, sold } = soDaily(days, close, hours);
  const out = new Map<number, SoSum>();
  for (const r of rows) {
    let s = out.get(r.i);
    if (!s) out.set(r.i, (s = { i: r.i, days: [], ex: 0, yen: 0, ref: (sold.get(r.i) || 1) - 1 }));
    s.days.push(r.d); s.ex += r.ex; s.yen += r.yen;
  }
  for (const s of out.values()) s.days.sort((a, b) => a - b);
  return [...out.values()].sort((a, b) => b.days.length - a.days.length || b.yen - a.yen);
}

/** 日ごと・商品ごとの疑い：止まった時台（L）・店全体の最終販売（C）・売り逃しの数と金額 */
export type SoDay = { d: number; i: number; L: number; C: number; ex: number; yen: number };

/**
 * 期間の日ごとに soCalc を（件数で切らずに）回した結果を、日×商品のまま返す（期間まとめ・止まる時刻の分布の元）。
 * 参照日はその日を除く期間のほかの日。sold：商品 → 販売のあった日の数
 */
export function soDaily(days: Map<number, Map<number, [number, number][]>>, close: Map<number, number>, hours: number[]): { rows: SoDay[]; sold: Map<number, number> } {
  const NH = hours.length;
  const tot = new Map<number, number[]>(), sold = new Map<number, number>();
  for (const m of days.values()) for (const [i, hs] of m) {
    let a = tot.get(i); if (!a) tot.set(i, (a = Array(NH).fill(0)));
    hs.forEach(([q], k) => { a![k] += q; });
    if (hs.some(([q]) => q > 0)) sold.set(i, (sold.get(i) || 0) + 1);
  }
  const rows: SoDay[] = [];
  for (const [d, m] of days) {
    const C = close.get(d);
    if (C == null) continue;
    const prof = new Map<number, number[]>();
    for (const [i, hs] of m) prof.set(i, tot.get(i)!.map((x, k) => x - hs[k][0]));
    for (const r of soCalc(m, prof, C, hours, Infinity)) rows.push({ d, i: r.i, L: r.L, C, ex: r.ex, yen: r.yen });
  }
  return { rows, sold };
}

/**
 * 止まった時台の分布：まとまり（日・週など）ごとに、時台ごとの件数を数える。
 * key(d)：その日が入るまとまりの番号。返すのは、まとまり → 時台（位置）ごとの件数
 */
export function stopCounts(rows: { d: number; L: number }[], nHours: number, key: (d: number) => number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const r of rows) {
    const k = key(r.d);
    let a = out.get(k);
    if (!a) out.set(k, (a = Array(nHours).fill(0)));
    if (r.L >= 0 && r.L < nHours) a[r.L]++;
  }
  return out;
}
