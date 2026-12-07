// 問い合わせの共通フック：古い応答は捨てる・読み込み中を示す・失敗を伝える、をここでまとめて面倒を見る
//
// 決まり：持つのは問い合わせの生の結果だけ。組み立て（shape）は描くたびに useMemo で行う。
// SQL が同じでも、組み立てに使う条件（deps）が変われば組み立て直す
// （例：列が時間帯のとき、時間帯の範囲は SQL ではなく組み立てで効かせている）。
import { useEffect, useRef, useState } from 'react';
import { query } from './duck';
import { useApp } from '../state/store';

type Rows = Record<string, unknown>[][];
export type SqlState<T> = { data: T | null; loading: boolean; error: string | null; /** 今の SQL の結果か（false なら前の結果を出している） */ fresh?: boolean };

/**
 * sqls が変わるたびに問い合わせる（null なら何もしない）。
 * 読み込み中も前の結果は残す（画面がちらつかないように）。loading・fresh で薄く見せる。
 * deps：組み立てに使う値。変わったら、問い合わせ直さずに組み立てだけやり直す。
 */
export function useSql<T>(sqls: string[] | null, shape: (rows: Rows) => T, deps: unknown[] = []): SqlState<T> {
  const key = sqls ? sqls.join('\n;\n') : '';
  // 集計用の表が入れ替わったら（同じ単品をまとめた・解いた）、SQL が同じでも問い合わせ直す。
  // 入れ替わる前の結果は出さない（商品の番号が変わるので、前の結果を今の名前で出すと食い違う）
  const ver = useApp((s) => s.ds);
  const [st, setSt] = useState<{ rows: Rows | null; key: string; ver: unknown; loading: boolean; error: string | null }>({ rows: null, key: '', ver: null, loading: !!sqls, error: null });
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  useEffect(() => {
    if (!sqls) return;
    let alive = true;
    setSt((s) => ({ ...s, loading: true, error: null }));
    Promise.all(sqls.map((q) => query(q)))
      .then((res) => { if (alive) setSt({ rows: res as Rows, key, ver, loading: false, error: null }); })
      .catch((e: unknown) => { if (alive) setSt((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) })); });
    return () => { alive = false; };
  }, [key, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  // 組み立ては「今の SQL の結果」に対してだけ行う。古い結果を今の条件で組み立て直すと食い違うので、
  // 読み込み中は前に組み立てたものをそのまま出す。問い合わせないとき（sqls が null）は何も出さない
  const fresh = !!sqls && !!st.rows && st.key === key && st.ver === ver;
  const last = useRef<{ rows: Rows | null; deps: unknown[]; data: T | null; ver: unknown }>({ rows: null, deps: [], data: null, ver });
  if (last.current.ver !== ver) last.current = { rows: null, deps: [], data: null, ver };
  if (fresh && (last.current.rows !== st.rows || deps.length !== last.current.deps.length || deps.some((d, i) => !Object.is(d, last.current.deps[i])))) {
    last.current = { rows: st.rows, deps, data: shapeRef.current(st.rows!), ver };
  }
  return { data: sqls ? last.current.data : null, loading: st.loading || (!!sqls && st.ver !== ver), error: st.error, fresh };
}
