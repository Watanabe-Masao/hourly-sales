import { relabel } from '../data/importer';
import { useMemo } from 'react';
import { NOSEL, fixSel, type Cond, type Sel } from '../lib/cond';
// 画面の状態（何を・どの範囲で・どう並べて見ているか）
import { create } from 'zustand';
import type { Dataset } from '../data/importer';
import { remapView, sanitizeView } from '../lib/remap';

export type Axis = 'date' | 'hour' | 'store' | 'trend'; // trend＝推移（同じ長さ・同じ曜日の並びの期間を、週の単位でさかのぼる）
export type Metric = 'a' | 'q' | 'p' | 'd' | 'l'; // 金額・数量・単価・値引・最終販売（時台）
export type View = {
  path: number[]; // 部門→ライン→クラス の番号
  flat: number | null; // 階層を飛ばした一覧（3=商品）
  period: string; // 'all' | 'ny' | 'm:2026-01' | 'd:12' | 'custom'
  from: number; to: number; // custom のときの日の番号
  h1: number | null; h2: number | null; // 時間帯（null=終日）
  store: number; // -1=全店
  axis: Axis;
  metric: Metric; // 主：マスの大きな数字
  sub: Metric | 'none'; // 副左：マスの下の小さな数字・左（主と同じなら出さない）
  sub2: Metric | 'none'; // 副右：マスの下の小さな数字・右（主・副左と同じなら出さない）
  unit: 'k' | 'y';
  sk: string; sd: 'd' | 'a'; sx: boolean; // 並べ替え（キー・向き・明示したか）
  ex: string[]; // 集計から外す "階層:番号"
  sel: Sel; // 階層ごとの絞り込み（複数可。空＝すべて）。開いている階層（path）と組で、保存しない
  hideEx: boolean; // 外した行を表から隠す
  cv: 'band' | 'abc' | 'disc'; // 商品のとき、構成比の場所に出すもの
  abc: 'A' | 'B' | 'C' | null; // ABC で表を絞る
  /** 並べる相手（lib/compare.ts の parseCmp）。'off'・'day'・'wk'・'prev'・'p:期間'・'st:店'・'n:階層:番号' */
  cmp: string;
  /** 比べる顔ぶれ（取得実績・共通店舗・共通店舗・対応日）。無ければ相手の種類の既定（compare.ts の popDefault） */ cpop?: 'all' | 'st' | 'pair';
  /** 並べるときの並べ方（時間帯・日・週・月。CA04）。見方を変えても残す */
  cg: 'h' | 'd' | 'w' | 'm';
  /** 推移の並べ方（日別・同曜日別・週別）。推移モードの表・グラフ・時間帯で共通。無ければ区間の長さで決める（lib/trend.ts trendModes） */ tm?: 'd' | 's' | 'w';
  /** 日の並べ方（日・週・月。CA04）。表の日別の列・グラフの日別・並べる欄の日付の並べ方で、同じ1つの設定 */
  /** 日・週・月。ふだんは持たない（期間の長さで決める。lib/grain.ts autoGrain）。集計の確かめなど、決めて見たいときだけ */ dg?: 'd' | 'w' | 'm';
  /** 合計か1日平均か（表・グラフ・並べる欄で共通。足せる量だけに効く。lib/metrics.ts の SCALE） */
  per: 'sum' | 'day';
};

export const initialView: View = {
  path: [], flat: null, period: 'all', from: 0, to: 0, h1: null, h2: null, store: -1, axis: 'date', metric: 'a', sub: 'q', sub2: 'none', unit: 'k',
  sk: 'tot', sd: 'd', sx: false, ex: [], sel: NOSEL, hideEx: false, cv: 'band', abc: null, cmp: 'off', cg: 'h', per: 'sum',
};

const LS = 'hourly-sales.view';
function restore(): View {
  try {
    const v = JSON.parse(localStorage.getItem(LS) || '{}');
    // 前の版の設定（並べる欄の「自動・合計・1日平均」cs）は、共通の per に置きかえたので捨てる（UI74-11）
    delete v.cs;
    // 合計・1日平均の切り替えは無くした（合計で見る。長さの違う期間を比べるときだけ、自動で1日平均）
    delete v.per;
    // 日・週・月のボタンも無くした（前の版で選んでいた値が黙って効き続けないように捨てる）
    delete v.dg;
    return { ...initialView, ...v, path: [], flat: null, sel: NOSEL };
  } catch { return initialView; }
}

type St = {
  /** 画面と集計が使うデータ（同じ単品のまとめを当てたあと） */
  ds: Dataset | null;
  /** 読み込みのときに知らせること（読めない指定を外したなど）。出したら null に戻す */ notice: string | null;
  /** 取り込んだままのデータ（端末に保存してあるもの。あとからデータを足すときは、こちらに足す） */
  raw: Dataset | null;
  v: View;
  setDs: (d: Dataset | null, raw?: Dataset | null) => void;
  set: (p: Partial<View> | ((v: View) => Partial<View>)) => void;
};

function save(v: View) {
  try { const { path: _p, flat: _f, sel: _s, ...keep } = v; localStorage.setItem(LS, JSON.stringify(keep)); } catch { /* 保存できない環境では無視 */ }
}

export const useApp = create<St>((set) => ({
  ds: null,
  raw: null,
  notice: null,
  v: restore(),
  // データを入れ替えたら、表の条件を新しい番号に付け直す（日・店・項目の番号が変わるため）
  setDs: (ds0, raw0) => set((s) => {
    const ds = ds0 && relabel(ds0), raw = ds0 ? raw0 ?? ds0 : null;
    if (!ds || s.ds === ds0) return { ds, raw };
    // 読めない指定を外したときだけ知らせる（データが無いだけの指定は、そのまま残す。UI75b-01）
    const notes: string[] = [];
    if (!s.ds) { const fix = sanitizeView(ds, s.v, notes); const notice = notes.length ? notes.join('／') : null; if (!Object.keys(fix).length) return { ds, raw, notice }; const v = { ...s.v, ...fix }; save(v); return { ds, raw, v, notice }; }
    const v = { ...s.v, ...remapView(s.ds, ds, s.v, notes) };
    save(v);
    return { ds, raw, v, notice: notes.length ? notes.join('／') : null };
  }),
  set: (p) => set((s) => {
    const v = { ...s.v, ...(typeof p === 'function' ? p(s.v) : p) };
    // 列の並べ方（列の軸・日の並べ方）が変わったら、列での並べ替えは外す（列の番号の意味が変わるため。UI73-04）
    if ((v.period !== s.v.period || v.from !== s.v.from || v.to !== s.v.to || v.dg !== s.v.dg || v.axis !== s.v.axis) && v.sk.startsWith('c:')) v.sk = 'tot';
    // 開いている階層が変わったら、絞り込みをその下に合わせる
    v.sel = fixSel(s.ds, v.path, v.sel);
    save(v);
    return { v };
  }),
}));

export const LV = ['部門', 'ライン', 'クラス', '商品'] as const;
/** 集計の条件（絞り込み＋除外）。参照が変わらないように、ex と sel が同じなら同じものを返す */
export function useCond(): Cond {
  const ex = useApp((s) => s.v.ex), sel = useApp((s) => s.v.sel);
  return useMemo(() => ({ ex, sel }), [ex, sel]);
}
export { LCOL } from '../lib/sql';
/** 表の行の階層 */
export const rowLevel = (v: View) => (v.flat != null && v.flat > v.path.length ? v.flat : Math.min(v.path.length, 3));

/** 表の条件を初めに戻す（保存したデータを消すとき。前のデータの番号を残さない） */
export function resetView() {
  // この端末に残る、このアプリの設定（表の条件・ヒント・画面の明るさ）をすべて消す
  try { Object.keys(localStorage).filter((k) => k.startsWith('hourly-sales.')).forEach((k) => localStorage.removeItem(k)); } catch { /* 無視 */ }
  useApp.setState({ v: initialView });
}
