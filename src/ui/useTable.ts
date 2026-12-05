import { useMemo } from 'react';
import { useSql, type SqlState } from '../data/useSql';
import { shapeTable, tableSql, type TableData, type Cell } from '../lib/agg';
import { useApp } from '../state/store';
import { comparePairs, viewDates } from '../lib/compare';
import { fillLast, lastRowsSql, lastStoreSql } from '../lib/lastsale';

/** 今の表示条件で表の集計を取る（問い合わせは共通の useSql で） */
export function useTable(): SqlState<TableData> {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const last = v.metric === 'l' && v.axis !== 'hour';
  const sqls = useMemo(() => (ds ? [tableSql(ds, v), ...(last ? [lastRowsSql(ds, v), lastStoreSql(ds, v)] : [])] : null), [ds, v, last]);
  return useSql(sqls, ([r, lr, ls]) => {
    const t = shapeTable(ds!, v, r as unknown as Parameters<typeof shapeTable>[2]);
    return last && lr && ls ? fillLast(v, t, lr.map((x) => ({ id: Number(x.id), sd: Number(x.sd), hx: x.hx == null ? null : Number(x.hx), ha: x.ha == null ? null : Number(x.ha) })), ls.map((x) => ({ sd: Number(x.sd), h: Number(x.h) }))) : t;
  }, [ds, v]);
}

/**
 * 比べる期間の集計。rows/tot は比べる側、cur/ctot は「両方そろった店・日」だけで集計した今の側。
 * 差・増減率は cur と rows で出す（片方しかない日を差に入れない）。比べる値がない行は rows に無く、差は「—」・並べ替えでは最後
 */
export type Base = { rows: Map<number, Cell>; tot: Cell; cur: Map<number, Cell>; ctot: Cell; n: number; want: number; full: boolean; from: string; to: string } | null;

/** 比べる期間の集計（行ごとの合計と全体）。比べないとき・比べる日がないときは null */
export function useCompare(): SqlState<Base> & { off: boolean } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const cp = useMemo(() => (ds ? comparePairs(ds, viewDates(ds, v), v.cmp, v.store) : null), [ds, v]);
  const sqls = useMemo(() => (ds && cp && cp.base.length ? [tableSql(ds, v, cp.base), tableSql(ds, v, cp.cur)] : null), [ds, v, cp]);
  const q = useSql(sqls, ([rb, rc]) => {
    const tb = shapeTable(ds!, v, rb as unknown as Parameters<typeof shapeTable>[2]);
    const tc = shapeTable(ds!, v, rc as unknown as Parameters<typeof shapeTable>[2]);
    const m = (t: typeof tb) => new Map(t.rows.filter((x) => !x.ex).map((x) => [x.id, x.t]));
    return { rows: m(tb), tot: tb.tot, cur: m(tc), ctot: tc.tot, n: cp!.n, want: cp!.want, full: cp!.cur.length === cp!.have, from: cp!.from, to: cp!.to } as Base;
  }, [ds, v, cp]);
  return { ...q, data: sqls ? q.data : null, off: v.cmp === 'off' };
}
