// 分析の条件（店・日付・時間帯・項目）の決まり。UIレビュー（UI-01・02・04・06・07）
//
// 条件の正本は1つ：表の指定（store の v）の 店・期間・時間帯。グラフ・日×時間帯・売り切れは、それを共有する。
// 開いている画面は、その中で絞った範囲（店・日・時間帯の「絞り」）と、見ている項目だけを自分で持つ。
//
// 操作の不変条件（__tests__/context.test.ts で確かめる）
//  ・店を変える   → 店だけ変わる。日付・時間帯・項目・見方はそのまま
//  ・日付を変える → 日付だけ変わる。店・時間帯・項目・見方はそのまま
//  ・時間帯を変える → 時間帯だけ変わる
//  ・見方（表・グラフ・日×時間帯・売り切れ）を変える → 項目と範囲はそのまま
//  ・とびとびの日は、とびとびのまま（連続した期間に広げない）
import type { Dataset } from '../data/importer';
import type { View } from '../state/store';
import { sameTarget, selOfView } from './datesel';
import type { Scope } from './scope';

/** 表の指定の、範囲の部分 */
export type Frame = Pick<View, 'store' | 'period' | 'from' | 'to' | 'h1' | 'h2'>;
export const FRAME_KEYS = ['store', 'period', 'from', 'to', 'h1', 'h2'] as const;

/** 表の指定の時間帯（時台の並び） */
export const frameHours = (ds: Dataset, v: Pick<View, 'h1' | 'h2'>): number[] =>
  v.h1 == null || v.h2 == null ? ds.hours.slice() : ds.hours.filter((h) => h >= v.h1! && h <= v.h2!);

/** 2つの指定で、どの範囲が変わったか（日付は、分析の範囲（暦の日）と取得できた日が同じなら変わっていない） */
export function frameDiff(ds: Dataset, a: Frame, b: Frame): { store: boolean; dates: boolean; hours: boolean } {
  return {
    store: a.store !== b.store,
    dates: !sameTarget(selOfView(ds, a), selOfView(ds, b)),
    hours: frameHours(ds, a).join() !== frameHours(ds, b).join(),
  };
}

/**
 * 表の指定が a から b に変わったとき、開いている画面の範囲を合わせる。変わった範囲だけを新しい指定にし、
 * 変わっていない範囲は、その画面で絞ったままにする（日付だけ変えたら、グラフで絞った店・時間帯は残る。UI-07）
 */
export function followFrame(ds: Dataset, a: Frame, b: Frame, sc: Scope): Scope {
  const d = frameDiff(ds, a, b);
  return {
    node: sc.node,
    store: d.store ? b.store : sc.store,
    sel: d.dates ? selOfView(ds, b) : sc.sel,
    hours: d.hours ? frameHours(ds, b) : sc.hours,
  };
}

/** 画面の指定（≡）で変えた値のうち、今の値と違うものだけ（同じ値まで書くと、変えていない範囲まで表の指定に揃ってしまう） */
export function changedKeys<T extends object>(cur: T, p: Partial<T>): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(p) as (keyof T)[]) if (JSON.stringify(p[k]) !== JSON.stringify(cur[k])) out[k] = p[k];
  return out;
}
