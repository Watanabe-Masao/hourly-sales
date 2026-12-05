import { useMemo } from 'react';
import { useSql, type SqlState } from '../data/useSql';
import { shapeTable, tableSql, type TableData, type Cell } from '../lib/agg';
import { useApp } from '../state/store';
import { compareDates, viewDates } from '../lib/compare';

/** 今の表示条件で表の集計を取る（問い合わせは共通の useSql で） */
export function useTable(): SqlState<TableData> {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const sqls = useMemo(() => (ds ? [tableSql(ds, v)] : null), [ds, v]);
  return useSql(sqls, ([r]) => shapeTable(ds!, v, r as unknown as Parameters<typeof shapeTable>[2]), [ds, v]);
}

export type Base = { rows: Map<number, Cell>; tot: Cell; n: number; want: number; from: string; to: string } | null;

/** 比べる期間の集計（行ごとの合計と全体）。比べないとき・比べる日がないときは null */
export function useCompare(): SqlState<Base> & { off: boolean } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const cd = useMemo(() => (ds ? compareDates(ds, viewDates(ds, v), v.cmp) : { dates: [], want: 0 }), [ds, v]);
  const sqls = useMemo(() => (ds && cd.dates.length ? [tableSql(ds, v, cd.dates)] : null), [ds, v, cd]);
  const q = useSql(sqls, ([r]) => {
    const t = shapeTable(ds!, v, r as unknown as Parameters<typeof shapeTable>[2]);
    return { rows: new Map(t.rows.filter((x) => !x.ex).map((x) => [x.id, x.t])), tot: t.tot, n: cd.dates.length, want: cd.want, from: ds!.dates[cd.dates[0]].label, to: ds!.dates[cd.dates[cd.dates.length - 1]].label } as Base;
  }, [ds, v, cd]);
  return { ...q, data: sqls ? q.data : null, off: v.cmp === 'off' };
}
