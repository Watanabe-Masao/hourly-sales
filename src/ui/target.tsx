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
import { datesPeriod, periodDates, viewDays } from '../lib/period';
import { chainOf } from './SalesTable';

/** 画面の範囲 → 指定の形（店・日付・時間帯・開いている項目）。そのほか（列・表示・比較・絞り込み）は表のまま */
export function scopeView(ds: Dataset, v: View, sc: Scope): View {
  const same = sc.dates.join() === viewDays(ds, v).join();
  // とびとびの日は、とびとびのまま（最初の日〜最後の日に広げない。UI-06）
  // 空の日の集まりは期間にしない（全期間に広がるのを防ぐ。UI73-01）
  const per = same || !sc.dates.length ? {} : datesPeriod(ds, sc.dates);
  const all = sc.hours.length === ds.hours.length;
  const hrs = all ? { h1: null, h2: null } : { h1: Math.min(...sc.hours), h2: Math.max(...sc.hours) };
  const [l, id] = sc.node;
  const path = l < 0 ? [] : chainOf(ds, Math.min(l, 2), l === 3 ? ds.levels[3][id][1] : id);
  const sel = l === 3 ? [[], [], [], [id]] : [[], [], [], []];
  return { ...v, ...per, ...hrs, store: sc.store, path, sel, flat: null };
}

/** 指定の形 → 画面の範囲 */
export function viewScope(ds: Dataset, vv: View): Scope {
  const dates = periodDates(ds, vv.period, vv.from, vv.to);
  const hours = vv.h1 == null || vv.h2 == null ? ds.hours : ds.hours.filter((h) => h >= vv.h1! && h <= vv.h2!);
  const it = vv.sel[3]?.length === 1 && vv.path.length === 3 ? vv.sel[3][0] : null;
  const node = it != null ? ([3, it] as [number, number]) : vv.path.length ? ([vv.path.length - 1, vv.path[vv.path.length - 1]] as [number, number]) : ROOT;
  return { node, store: vv.store, dates, hours };
}
