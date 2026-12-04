import { useMemo } from 'react';
import { useSql, type SqlState } from '../data/useSql';
import { shapeTable, tableSql, type TableData } from '../lib/agg';
import { useApp } from '../state/store';

/** 今の表示条件で表の集計を取る（問い合わせは共通の useSql で） */
export function useTable(): SqlState<TableData> {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const sqls = useMemo(() => (ds ? [tableSql(ds, v)] : null), [ds, v]);
  return useSql(sqls, ([r]) => shapeTable(ds!, v, r as unknown as Parameters<typeof shapeTable>[2]));
}
