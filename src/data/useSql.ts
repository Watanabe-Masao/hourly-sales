// 問い合わせの共通フック：古い応答は捨てる・読み込み中を示す・失敗を伝える、をここでまとめて面倒を見る
//
// 決まり：持つのは問い合わせの生の結果だけ。組み立て（shape）は描くたびに useMemo で行う。
// SQL が同じでも、組み立てに使う条件（deps）が変われば組み立て直す
// （例：列が時間帯のとき、時間帯の範囲は SQL ではなく組み立てで効かせている）。
import { useEffect, useRef, useState } from 'react';
import { query } from './duck';

type Rows = Record<string, unknown>[][];
export type SqlState<T> = { data: T | null; loading: boolean; error: string | null; /** 今の SQL の結果か（false なら前の結果を出している） */ fresh?: boolean };

/**
 * sqls が変わるたびに問い合わせる（null なら何もしない）。
 * 読み込み中も前の結果は残す（画面がちらつかないように）。loading・fresh で薄く見せる。
 * deps：組み立てに使う値。変わったら、問い合わせ直さずに組み立てだけやり直す。
 */
export function useSql<T>(sqls: string[] | null, shape: (rows: Rows) => T, deps: unknown[] = []): SqlState<T> {
  const key = sqls ? sqls.join('\n;\n') : '';
  const [st, setSt] = useState<{ rows: Rows | null; key: string; loading: boolean; error: string | null }>({ rows: null, key: '', loading: !!sqls, error: null });
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  useEffect(() => {
    if (!sqls) return;
    let alive = true;
    setSt((s) => ({ ...s, loading: true, error: null }));
    Promise.all(sqls.map((q) => query(q)))
      .then((res) => { if (alive) setSt({ rows: res as Rows, key, loading: false, error: null }); })
      .catch((e: unknown) => { if (alive) setSt((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) })); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 組み立ては「今の SQL の結果」に対してだけ行う。古い結果を今の条件で組み立て直すと食い違うので、
  // 読み込み中は前に組み立てたものをそのまま出す。問い合わせないとき（sqls が null）は何も出さない
  const fresh = !!sqls && !!st.rows && st.key === key;
  const last = useRef<{ rows: Rows | null; deps: unknown[]; data: T | null }>({ rows: null, deps: [], data: null });
  if (fresh && (last.current.rows !== st.rows || deps.length !== last.current.deps.length || deps.some((d, i) => !Object.is(d, last.current.deps[i])))) {
    last.current = { rows: st.rows, deps, data: shapeRef.current(st.rows!) };
  }
  return { data: sqls ? last.current.data : null, loading: st.loading, error: st.error, fresh };
}
