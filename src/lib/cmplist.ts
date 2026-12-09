// 比べた結果の一覧（D3 の比較画面の形）：行ごとに A・B・対比（5段階）・率・差。片方にしかない行は分けて最後に。
// 差・率は比較の正本（agg.ts の cmpVal）から読み、ここでは段階に分けて並べるだけ
import { cmpVal, type Cell, type CmpVal } from './agg';
import type { View } from '../state/store';
import { tooSmall } from './claims';

/** 対比（A ÷ B）の5段階。境目は D3 の既定と同じ 120・105・95・80%（設定のボタンは置かない） */
export type Band = 'up' | 'up2' | 'flat' | 'dn2' | 'dn';
export const BANDS: { k: Band; mark: string; label: string }[] = [
  { k: 'up', mark: '↑', label: '120%以上' },
  { k: 'up2', mark: '↗', label: '105〜120%' },
  { k: 'flat', mark: '→', label: '95〜105%' },
  { k: 'dn2', mark: '↘', label: '80〜95%' },
  { k: 'dn', mark: '↓', label: '80%未満' },
];
/** 増減率（(A−B)÷B）から段階へ。率が出せない（B が 0 以下など）なら null */
export function bandOf(rate: number | null): Band | null {
  if (rate == null || !Number.isFinite(rate)) return null;
  const r = 1 + rate;
  return r >= 1.2 ? 'up' : r >= 1.05 ? 'up2' : r >= 0.95 ? 'flat' : r >= 0.8 ? 'dn2' : 'dn';
}

export type CmpLine = {
  id: number;
  /** A（今）・B（相手）の元の集計。無い側は undefined */ a?: Cell; b?: Cell;
  /** 片方にしか記録の無い行 */ only: 'a' | 'b' | null;
  /** 少なすぎて段階・率の順位を決められない行（lib/claims.ts tooSmall）。段階は付けず、率の並びでは最後 */ small: boolean;
  v: CmpVal; band: Band | null;
};

/** 並べ方：up＝伸びた額の大きい順（トップ）、dn＝落ちた額の大きい順（ワースト）、rup＝伸び率の高い順、rdn＝落ち率の高い順、abs＝動いた額の大きい順 */
export type CmpSort = 'up' | 'dn' | 'rup' | 'rdn' | 'abs';
export const SORT_LABEL: [CmpSort, string][] = [['up', '伸びた額'], ['dn', '落ちた額'], ['rup', '伸び率'], ['rdn', '落ち率']];
/** 行の一覧を作る。両方にある行を sort の順、そのあと A だけ・B だけ。差・率が出せない行は、その並びの最後 */
export function cmpLines(cur: Map<number, Cell>, base: Map<number, Cell>, metric: View['metric'], sort: CmpSort = 'abs', tot?: [Cell, Cell]): CmpLine[] {
  const ids = new Set([...cur.keys(), ...base.keys()]);
  const out: CmpLine[] = [];
  for (const id of ids) {
    const a = cur.get(id), b = base.get(id);
    const only = a && !b ? 'a' : b && !a ? 'b' : null;
    const v = cmpVal(a, b, metric);
    const small = !!tot && tooSmall(a, b, tot[0], tot[1]);
    out.push({ id, a, b, only, small, v, band: only || small ? null : bandOf(v.rate.v) });
  }
  const rank = (x: CmpLine) => (x.only === 'a' ? 1 : x.only === 'b' ? 2 : 0);
  const key = (x: CmpLine): number => {
    const d = x.v.diff.v, r = x.v.rate.v;
    if (sort === 'abs') return d == null ? -Infinity : Math.abs(d);
    if (sort === 'up') return d == null ? -Infinity : d;
    if (sort === 'dn') return d == null ? -Infinity : -d;
    if (sort === 'rup') return r == null || x.small ? -Infinity : r;
    return r == null || x.small ? -Infinity : -r;
  };
  return out.sort((x, y) => rank(x) - rank(y) || key(y) - key(x));
}
