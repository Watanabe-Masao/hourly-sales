import { useEffect, useState } from 'react';
import { query } from '../data/duck';
import { shapeTable, tableSql, type TableData } from '../lib/agg';
import { useApp } from '../state/store';

/** 今の表示条件で表の集計を取る */
export function useTable(): TableData | null {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const [data, setData] = useState<TableData | null>(null);
  useEffect(() => {
    if (!ds) return;
    let alive = true;
    query(tableSql(ds, v)).then((res) => {
      if (alive) setData(shapeTable(ds, v, res as { id: number; k: number; q: number; a: number; disc: number; dx: number }[]));
    });
    return () => { alive = false; };
  }, [ds, v]);
  return data;
}
