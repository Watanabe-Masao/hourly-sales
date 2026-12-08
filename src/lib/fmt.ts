import type { View } from '../state/store';
import { metricVal, discRate, type Cell } from './agg';
import { hn } from './period';

export const fmtInt = (v: number) => Math.round(v).toLocaleString('ja-JP');

/** 金額の表示（千円／円） */
export const money = (v: number, unit: View['unit'], suffix = true) =>
  unit === 'k' ? (Math.abs(v) >= 100000 ? fmtInt(v / 1000) : (v / 1000).toFixed(1)) + (suffix ? '千円' : '') : fmtInt(v) + (suffix ? '円' : '');

/** 表のマスの上段 */
export function cellMain(c: Cell, v: View): string {
  const x = metricVal(c, v.metric);
  if (x == null || !Number.isFinite(x)) return '';
  if (v.metric === 'a' || v.metric === 'd') return money(x, v.unit, false);
  if (v.metric === 'l') return hn(x);
  return fmtInt(x);
}

/** 表のマスの下段（副）。単位つきで小さく */
export function cellSub(c: Cell, v: View, which: 'sub' | 'sub2' = 'sub'): string {
  const m = v[which];
  if (m === 'none' || m === v.metric || (which === 'sub2' && m === v.sub)) return '';
  const x = metricVal(c, m);
  if (x == null || !Number.isFinite(x)) return '';
  if (m === 'a') return money(x, v.unit, true);
  if (m === 'd') return `値引${money(x, v.unit, true)}`;
  if (m === 'q') return `${fmtInt(x)}点`;
  if (m === 'p') return `${fmtInt(x)}円`;
  return `最終${hn(x)}`;
}

export const rateTxt = (c: Cell) => { const r = discRate(c); return r == null ? '' : (r * 100).toFixed(1) + '%'; };
export const unitLabel = (v: View) => (v.metric === 'l' ? '中央値' : v.metric === 'q' ? '点' : v.metric === 'p' ? '円' : v.unit === 'k' ? '千円' : '円');
export const metricLabel: Record<View['metric'], string> = { a: '金額', q: '数量', p: '単価', d: '値引', l: '最終販売' };

/** 最終販売の大きい数字・小さい数字の意味（画面に書き添える。metrics.ts の lastAgg・lastRange） */
export const LAST_DEF = '最終販売：大きい数字＝店×日ごとの「最後に売れた時台」の中央値（典型的な店）。小さい数字＝真ん中の半分の範囲（店×日が4つ以上のとき）。売れなかった店×日・記録の無い日は数えません。';
/** 値引率の定義（画面に書き添える） */
export const DISC_DEF = '値引率＝値引（税抜）÷（売上＋値引）。値引前の売価に対する割合（売変率と同じ考え方）。';
