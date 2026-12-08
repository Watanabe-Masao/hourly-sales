// 表の指標「最終販売」：行（部門・ライン・クラス・商品）ごとの、その日に売れた最後の時台
//  ・まとめ方は1つ：店・日ごとの最終販売を、日ごとに「店のうち遅いほう」にし、複数の日なら日の中央値（下側）
//    日別の列＝その日（全店なら遅い店）、店の列＝その店の日の中央値、合計＝日の中央値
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

/** 店・日ごとの値を、日ごとに店のうち遅いほう → 日の中央値（下側）にまとめる */
export function lastOf(vals: Map<number, number>, keep?: (sd: number) => boolean): number | null {
  const day = new Map<number, number>();
  for (const [sd, h] of vals) { if (keep && !keep(sd)) continue; const d = sd % SD; day.set(d, Math.max(day.get(d) ?? -1, h)); }
  if (!day.size) return null;
  const xs = [...day.values()].sort((a, b) => a - b);
  return xs[Math.floor((xs.length - 1) / 2)];
}

type Raw = { id: number; sd: number; hx: number | null; ha: number | null }[];

/** 表の各マスに最終販売（Cell の l）を入れる。列が時間帯のときは入れない */
export function fillLast(v: View, t: TableData, raw: Raw): TableData {
  if (v.axis === 'hour') return t;
  const byRow = new Map<number, Map<number, number>>(), all = new Map<number, number>();
  const own = new Set(t.rows.filter((r) => r.ex === 'own').map((r) => r.id));
  const tot = raw.some((r) => r.id === -1); // 合計行の値が来ているか（来ていなければ、前の作りで行の最大）
  for (const r of raw) {
    if (r.id === -1) { if (r.hx != null) all.set(r.sd, r.hx); continue; }
    const h = own.has(r.id) ? r.ha : r.hx;
    if (h == null) continue;
    let m = byRow.get(r.id); if (!m) byRow.set(r.id, (m = new Map())); m.set(r.sd, h);
    if (!tot && !own.has(r.id)) all.set(r.sd, Math.max(all.get(r.sd) ?? -1, h));
  }
  const inCol = (k: number) => (sd: number) => (v.axis === 'date' ? sd % SD === k : Math.floor(sd / SD) === k);
  const put = (c: Cell | undefined, m: Map<number, number> | undefined, keep?: (sd: number) => boolean) => {
    if (!c || !m) return;
    const x = lastOf(m, keep);
    if (x != null) c.l = x;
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
