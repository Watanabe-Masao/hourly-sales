// 指定（①〜⑦）の画面が読み書きする相手。ふだんは表（store の v）。グラフと内訳・日×時間帯を開いている間は、その画面の範囲
// （店・日付・時間帯・開いている項目）を読み書きする。開いている画面の今の選択と、指定の表示・変更をつなぐため
import { createContext, useContext } from 'react';
import { useApp, type View } from '../state/store';

export type Target = { v: View; set: (p: Partial<View>) => void; what?: string };
export const TargetCtx = createContext<Target | null>(null);

export function useTarget(): Target {
  const t = useContext(TargetCtx);
  const v = useApp((s) => s.v), set = useApp((s) => s.set);
  return t ?? { v, set: (p) => set(p) };
}

import type { Dataset } from '../data/importer';
import { ROOT, type Scope } from '../lib/scope';
import { sameSpec, selOfView } from '../lib/datesel';
import { chainOf } from './SalesTable';

/** 画面の範囲 → 指定の形（店・日付・時間帯・開いている項目）。そのほか（列・表示・比較・絞り込み）は表のまま */
export function scopeView(ds: Dataset, v: View, sc: Scope): View {
  // 期間は、範囲が持つ指定（正本）のまま。とびとびの日は、とびとびのまま（UI-06・UI72c-02）
  // 空の選んだ日は空のまま（全期間にしない。UI73-01・UI75-03）。取得できた日が無くても、指定した暦はそのまま渡す
  const per = sameSpec(sc.sel, selOfView(ds, v)) ? {} : sc.sel.spec;
  const all = sc.hours.length === ds.hours.length;
  const hrs = all ? { h1: null, h2: null } : { h1: Math.min(...sc.hours), h2: Math.max(...sc.hours) };
  const [l, id] = sc.node;
  const path = l < 0 ? [] : chainOf(ds, Math.min(l, 2), l === 3 ? ds.levels[3][id][1] : id);
  const sel = l === 3 ? [[], [], [], [id]] : [[], [], [], []];
  return { ...v, ...per, ...hrs, store: sc.store, path, sel, flat: null };
}

/** 指定の形 → 画面の範囲 */
export function viewScope(ds: Dataset, vv: View): Scope {

  const hours = vv.h1 == null || vv.h2 == null ? ds.hours : ds.hours.filter((h) => h >= vv.h1! && h <= vv.h2!);
  const it = vv.sel[3]?.length === 1 && vv.path.length === 3 ? vv.sel[3][0] : null;
  const node = it != null ? ([3, it] as [number, number]) : vv.path.length ? ([vv.path.length - 1, vv.path[vv.path.length - 1]] as [number, number]) : ROOT;
  return { node, store: vv.store, sel: selOfView(ds, vv), hours };
}
