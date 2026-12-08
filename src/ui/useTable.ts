import { useMemo } from 'react';
import { useSql, type SqlState } from '../data/useSql';
import { colExpr, compareSql, effectiveEx, exFlag, hourIn, shapeCompare, shapeTable, tableSql, tableWhere, type TableData, type Cell } from '../lib/agg';
import { nodeName, nodeWhere } from '../lib/scope';
import { SUMS } from '../lib/sql';
import { useApp } from '../state/store';
import { cmpSides, parseCmp, viewDates, type Sides } from '../lib/compare';
import { ROOT, type Node } from '../lib/scope';
import { fillLast, lastRowsSql } from '../lib/lastsale';

/** 今の表示条件で表の集計を取る（問い合わせは共通の useSql で） */
export function useTable(): SqlState<TableData> & { stale: boolean } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const last = (v.metric === 'l' || v.sub === 'l' || v.sub2 === 'l') && v.axis !== 'hour';
  const sqls = useMemo(() => (ds ? [tableSql(ds, v), ...(last ? [lastRowsSql(ds, v)] : [])] : null), [ds, v, last]);
  const q = useSql(sqls, ([r, lr]) => {
    const t = shapeTable(ds!, v, r as unknown as Parameters<typeof shapeTable>[2]);
    return last && lr ? fillLast(v, t, lr.map((x) => ({ id: Number(x.id), sd: Number(x.sd), hx: x.hx == null ? null : Number(x.hx), ha: x.ha == null ? null : Number(x.ha) }))) : t;
  }, [ds, v]);
  // 今の条件の結果がまだ来ていない（前の条件の結果を出している）
  return { ...q, stale: !!sqls && (q.loading || !q.fresh) };
}

/**
 * 比べる期間の集計。rows/tot は比べる側、cur/ctot は「両方そろった店・日」だけで集計した今の側。
 * 差・増減率は cur と rows で出す（片方しかない日を差に入れない）。比べる値がない行は rows に無く、差は「—」・並べ替えでは最後
 */
export type Base = { rows: Map<number, Cell>; tot: Cell; cur: Map<number, Cell>; ctot: Cell; n: number; want: number; full: boolean; from: string; to: string; sides: Sides } | null;

const perDay = (t: { rows: Map<number, Cell>; tot: Cell }, n: number) => {
  const k = (c: Cell) => { for (let i = 0; i < 4; i++) c[i] /= n; };
  t.rows.forEach(k); k(t.tot);
};

/** 比べる期間の集計（行ごとの合計と全体）。比べないとき・比べる日がないときは null */
export function useCompare(): SqlState<Base> & { off: boolean; stale: boolean; /** 記録の無い側（並べられない） */ empty: 'cur' | 'base' | null } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  // 並べる相手（共通の設定）から、基準と相手の店×日の組を作る。項目を並べるのは表では出さない（グラフで見る）
  const cmp = parseCmp(v.cmp);
  const node: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
  const cp = useMemo(() => (ds && cmp.k !== 'node' ? cmpSides(ds, cmp, viewDates(ds, v), v.store, node) : null), [ds, v]); // eslint-disable-line react-hooks/exhaustive-deps
  // 比べるための集計は、表の SQL とは別（列の並べ方に左右されない。lib/agg.ts の compareSql）。店は組の中に入っているので、店の絞り込みは外す
  // 記録の無い側があれば並べない（0 として差を作らない。UI71-02）
  const sqls = useMemo(() => (ds && cp && cp.base.length && cp.cur.length ? [compareSql(ds, { ...v, store: -1 }, cp.base), compareSql(ds, { ...v, store: -1 }, cp.cur)] : null), [ds, v, cp]);
  const q = useSql(sqls, ([rb, rc]) => {
    const tb = shapeCompare(rb as unknown as Parameters<typeof shapeCompare>[0]);
    const tc = shapeCompare(rc as unknown as Parameters<typeof shapeCompare>[0]);
    // 長さの違う期間は、両方を1日平均（記録のある日あたり）にそろえて差を出す（UI71-01）
    if (cp!.perDay) { perDay(tb, cp!.baseDays); perDay(tc, cp!.curDays); }
    const bd = cp!.baseDates;
    return { rows: tb.rows, tot: tb.tot, cur: tc.rows, ctot: tc.tot, n: cp!.pairs?.n ?? cp!.curDays, want: cp!.pairs?.want ?? cp!.curDays, full: cp!.pairs?.full ?? true, from: bd.length ? ds!.dates[bd[0]].label : '', to: bd.length ? ds!.dates[bd[bd.length - 1]].label : '', sides: cp! } as Base;
  }, [ds, v, cp]);
  const empty = cp ? (!cp.base.length ? 'base' : !cp.cur.length ? 'cur' : null) : null;
  return { ...q, empty, data: sqls ? q.data : null, off: v.cmp === 'off', stale: !!sqls && (q.loading || !q.fresh) };
}

/** 表で項目どうしを並べる（UI71-06）：相手の項目の、表と同じ列ごとの合計。表の下に「相手」と「差」の行として出す */
export type CmpRow = { name: string; tot: Cell; col: Map<number, Cell> } | null;
export function useCmpRow(): SqlState<CmpRow> {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const c = parseCmp(v.cmp);
  const sqls = useMemo(() => {
    if (!ds || c.k !== 'node') return null;
    // 今の店・期間・時間帯・絞り込み（単品の絞り込みは外す）・除外のまま、項目だけを相手にする
    const w = [...tableWhere(ds, { ...v, path: [], sel: [v.sel[0] ?? [], v.sel[1] ?? [], v.sel[2] ?? [], []] }), ...nodeWhere(c.node), `NOT ${exFlag(effectiveEx(ds, v))}`];
    return [`SELECT ${colExpr(ds, v)} AS k, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1`];
  }, [ds, v]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useSql(sqls, ([r]) => {
    const col = new Map<number, Cell>(), tot: Cell = [0, 0, 0, 0];
    for (const x of r) {
      const k = Number(x.k), cell: Cell = [Number(x.q), Number(x.a), Number(x.disc), Number(x.dx)];
      col.set(k, cell);
      // 合計の列は表と同じ決まり：時間帯の列は時間帯の範囲だけ、推移の列は今の期間（0）だけ
      if (v.axis === 'hour' ? hourIn(v, k) : v.axis === 'trend' ? k === 0 : true) for (let i = 0; i < 4; i++) tot[i] += cell[i];
    }
    return { name: c.k === 'node' ? nodeName(ds!, c.node) : '', tot, col } as CmpRow;
  }, [ds, v]);
  return { ...q, data: sqls ? q.data : null };
}
