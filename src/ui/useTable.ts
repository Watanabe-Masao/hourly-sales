import { useMemo } from 'react';
import { useSql, type SqlState } from '../data/useSql';
import { compareSql, shapeCompare, shapeTable, tableSql, type TableData, type Cell } from '../lib/agg';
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

/** 比べる期間の集計（行ごとの合計と全体）。比べないとき・比べる日がないときは null */
export function useCompare(): SqlState<Base> & { off: boolean; stale: boolean } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  // 並べる相手（共通の設定）から、基準と相手の店×日の組を作る。項目を並べるのは表では出さない（グラフで見る）
  const cmp = parseCmp(v.cmp);
  const node: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
  const cp = useMemo(() => (ds && cmp.k !== 'node' ? cmpSides(ds, cmp, viewDates(ds, v), v.store, node) : null), [ds, v]); // eslint-disable-line react-hooks/exhaustive-deps
  // 比べるための集計は、表の SQL とは別（列の並べ方に左右されない。lib/agg.ts の compareSql）。店は組の中に入っているので、店の絞り込みは外す
  const sqls = useMemo(() => (ds && cp && cp.base.length ? [compareSql(ds, { ...v, store: -1 }, cp.base), compareSql(ds, { ...v, store: -1 }, cp.cur)] : null), [ds, v, cp]);
  const q = useSql(sqls, ([rb, rc]) => {
    const tb = shapeCompare(rb as unknown as Parameters<typeof shapeCompare>[0]);
    const tc = shapeCompare(rc as unknown as Parameters<typeof shapeCompare>[0]);
    const bd = cp!.baseDates;
    return { rows: tb.rows, tot: tb.tot, cur: tc.rows, ctot: tc.tot, n: cp!.pairs?.n ?? cp!.curDays, want: cp!.pairs?.want ?? cp!.curDays, full: cp!.pairs?.full ?? true, from: bd.length ? ds!.dates[bd[0]].label : '', to: bd.length ? ds!.dates[bd[bd.length - 1]].label : '', sides: cp! } as Base;
  }, [ds, v, cp]);
  return { ...q, data: sqls ? q.data : null, off: v.cmp === 'off', stale: !!sqls && (q.loading || !q.fresh) };
}
