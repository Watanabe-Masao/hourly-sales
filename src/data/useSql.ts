// 問い合わせの共通フック：古い応答は捨てる・読み込み中を示す・失敗を伝える、をここでまとめて面倒を見る
import { useEffect, useRef, useState } from 'react';
import { query } from './duck';

export type SqlState<T> = { data: T | null; loading: boolean; error: string | null };

/**
 * sqls が変わるたびに問い合わせる（null なら何もしない）。
 * 読み込み中も前の結果は残す（画面がちらつかないように）。loading で薄く見せる。
 */
export function useSql<T>(sqls: string[] | null, shape: (rows: Record<string, unknown>[][]) => T): SqlState<T> {
  const [st, setSt] = useState<SqlState<T>>({ data: null, loading: !!sqls, error: null });
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  const key = sqls ? sqls.join('\n;\n') : '';
  useEffect(() => {
    if (!sqls) return;
    let alive = true;
    setSt((s) => ({ ...s, loading: true, error: null }));
    Promise.all(sqls.map((q) => query(q)))
      .then((res) => { if (alive) setSt({ data: shapeRef.current(res as Record<string, unknown>[][]), loading: false, error: null }); })
      .catch((e: unknown) => { if (alive) setSt((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) })); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return st;
}
