// 表の指標「最終販売」：行（部門・ライン・クラス・商品）ごとの、その日に売れた最後の時台
//  ・まとめ方（統計の段階で変えた。レビュー R13・第2回審査 5）：マスに入る店×日の最終販売を並べた中央値（下側）。
//    店×日を同じ重さで数える＝典型的な店の最終販売。あわせて真ん中の半分（第1〜第3四分位）と、
//    「日ごとの遅い店」の中央値（全店のどこかで販売が続いている時刻）を持つ。定義は metrics.ts（lastAgg・lastRange・lastTop）
//  ・数えるのは売れた時台のある店×日だけ。記録なし・未取込・売れなかった店×日を 0 時台などとして数えない
//  ・時台を出すだけで、店全体と比べた判定（早い・遅い）はしない（渡辺さん 2026-12-05「余計な判定は今は不用」）
//  ・営業時間や在庫は取り込んでいないので、閉店・欠品とは呼ばない
//  ・「売れた時台」の決まり（表・最終販売の詳細・売り切れで同じ。レビュー R13）：その時台の、対象の中の差し引き数量がプラス。
//    返品だけの時台や、売れた分と同じだけ返品がある時台（まとめた単品の中で、ほかの商品の返品と打ち消し合うなど）は、売れた時台に数えない
import type { Dataset } from '../data/importer';
import type { View } from '../state/store';
import { rowLevel } from '../state/store';
import { effectiveEx, exFlag, tableWhere, type TableData, type Cell } from './agg';
import { LCOL } from './sql';
import { SD } from './compare';
import { hourDist, quantileLow } from './metrics';
import { dateCols } from './grain';

/** マスの最終販売の要約。n＝数えた店×日、q1・q3＝真ん中の半分（件数不足なら null）、top＝日ごとの遅い店の中央値 */
export type LastStat = { n: number; q1: number | null; q3: number | null; top: number };

/** 行×店・日の最終販売。hx＝外した項目を除いて、ha＝除かずに（自分が外された行は自分の値を見せる） */
export function lastRowsSql(ds: Dataset, v: View): string {
  const w = tableWhere(ds, v);
  const f = `(SELECT *, ${exFlag(effectiveEx(ds, v))} AS x FROM facts WHERE ${w.join(' AND ')})`;
  // 合計行（id ＝ −1）は、行ごとの最終販売の最大ではなく、対象全体の時台ごとの差し引き数量から求める
  // （最終販売は足し合わせられない指標。行の最大で求めると、同じ対象でも、表の階層によって違う時台が出る。PR #66 レビュー R66-01）
  return `SELECT id, sd, max(h) FILTER (WHERE qx > 0) AS hx, max(h) FILTER (WHERE qa > 0) AS ha FROM (
      SELECT ${LCOL[rowLevel(v)]} AS id, store * ${SD} + d AS sd, h, sum(q) FILTER (WHERE NOT x) AS qx, sum(q) AS qa FROM ${f} GROUP BY 1, 2, 3
    ) GROUP BY 1, 2
    UNION ALL
    SELECT -1 AS id, sd, max(h) FILTER (WHERE qx > 0) AS hx, NULL AS ha FROM (
      SELECT store * ${SD} + d AS sd, h, sum(q) FILTER (WHERE NOT x) AS qx FROM ${f} GROUP BY 1, 2
    ) GROUP BY 1, 2`;
}

/** 店・日ごとの最終販売を、店×日の中央値（下側）と範囲・日ごとの遅い店の中央値にまとめる */
export function lastStat(vals: Map<number, number>, keep?: (sd: number) => boolean): { med: number; st: LastStat } | null {
  const hs: number[] = [], day = new Map<number, number>();
  for (const [sd, h] of vals) {
    if (keep && !keep(sd)) continue;
    hs.push(h);
    const d = sd % SD; day.set(d, Math.max(day.get(d) ?? -1, h));
  }
  const m = hourDist(hs);
  if (m.med.v == null) return null;
  return { med: m.med.v, st: { n: m.n, q1: m.q1.v, q3: m.q3.v, top: quantileLow([...day.values()].sort((a, b) => a - b), 0.5)! } };
}
/** 店×日の中央値（下側）だけ */
export const lastOf = (vals: Map<number, number>, keep?: (sd: number) => boolean): number | null => lastStat(vals, keep)?.med ?? null;

type Raw = { id: number; sd: number; hx: number | null; ha: number | null }[];

/** 表の各マスに最終販売（Cell の l）を入れる。列が時間帯のときは入れない */
/** ds：日別を週・月にまとめた列のとき、日から列を引くのに使う */
export function fillLast(v: View, t: TableData, raw: Raw, ds?: Dataset): TableData {
  if (v.axis === 'hour') return t;
  const byRow = new Map<number, Map<number, number>>(), all = new Map<number, number>();
  const own = new Set(t.rows.filter((r) => r.ex === 'own').map((r) => r.id));
  // 合計行は、lastRowsSql が返す合計（id ＝ −1）だけから入れる。行の最大で代わりに求めることはしない
  // （それは同じ対象でも階層で違う時台を出す、誤った求め方。合計が来なければ、合計行の最終販売は出さない）
  for (const r of raw) {
    if (r.id === -1) { if (r.hx != null) all.set(r.sd, r.hx); continue; }
    const h = own.has(r.id) ? r.ha : r.hx;
    if (h == null) continue;
    let m = byRow.get(r.id); if (!m) byRow.set(r.id, (m = new Map())); m.set(r.sd, h);
  }
  const dc = ds ? dateCols(ds, v) : null;
  const inCol = (k: number) => (sd: number) => (v.axis === 'date' ? (dc ? dc.colOf.get(sd % SD) === k : sd % SD === k) : Math.floor(sd / SD) === k);
  const put = (c: Cell | undefined, m: Map<number, number> | undefined, keep?: (sd: number) => boolean) => {
    if (!c || !m) return;
    const x = lastStat(m, keep);
    if (x) { c.l = x.med; c.ls = x.st; }
  };
  for (const r of t.rows) {
    const m = byRow.get(r.id);
    put(r.t, m);
    for (const k of t.colKeys) put(r.c.get(k), m, inCol(k));
  }
  put(t.tot, all);
  for (const k of t.colKeys) put(t.totCol.get(k), all, inCol(k));
  return t;
}

/** 比べる：行×店・日の最終販売を、その側の店×日（sd）だけで。店はその組に入っているので、店の絞り込みは外す（compareSql と同じ） */
export function lastSideSql(ds: Dataset, v: View, sd: number[]): string {
  const w = tableWhere(ds, { ...v, store: -1 }, sd);
  return `SELECT id, sd, max(h) FILTER (WHERE q > 0) AS h FROM (
      SELECT ${LCOL[rowLevel(v)]} AS id, store * ${SD} + d AS sd, h, sum(q) AS q FROM facts WHERE ${w.join(' AND ')} AND NOT ${exFlag(effectiveEx(ds, v))} GROUP BY 1, 2, 3
    ) GROUP BY 1, 2`;
}
/** 行ごとの最終販売（店×日の中央値。表の最終販売と同じ lastOf）と、使った店×日の数 */
export function lastByRow(rows: { id: unknown; sd: unknown; h: unknown }[]): Map<number, { h: number; n: number }> {
  const by = new Map<number, Map<number, number>>();
  for (const r of rows) { if (r.h == null) continue; const id = Number(r.id); let m = by.get(id); if (!m) by.set(id, (m = new Map())); m.set(Number(r.sd), Number(r.h)); }
  const out = new Map<number, { h: number; n: number }>();
  for (const [id, m] of by) { const x = lastOf(m); if (x != null) out.set(id, { h: x, n: m.size }); }
  return out;
}
