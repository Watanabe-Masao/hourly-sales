import type { View } from '../state/store';
import { metricVal, discRate, type Cell } from './agg';

export const fmtInt = (v: number) => Math.round(v).toLocaleString('ja-JP');

/** 金額の表示（千円／円） */
export const money = (v: number, unit: View['unit'], suffix = true) =>
  unit === 'k' ? (Math.abs(v) >= 100000 ? fmtInt(v / 1000) : (v / 1000).toFixed(1)) + (suffix ? '千円' : '') : fmtInt(v) + (suffix ? '円' : '');

/** 表のマスの上段 */
export function cellMain(c: Cell, v: View): string {
  const x = metricVal(c, v.metric);
  if (x == null || !Number.isFinite(x)) return '';
  if (v.metric === 'a' || v.metric === 'd') return money(x, v.unit, false);
  return fmtInt(x);
}

export const rateTxt = (c: Cell) => { const r = discRate(c); return r == null ? '' : (r * 100).toFixed(1) + '%'; };
export const unitLabel = (v: View) => (v.metric === 'q' ? '点' : v.metric === 'p' ? '円' : v.unit === 'k' ? '千円' : '円');
export const metricLabel: Record<View['metric'], string> = { a: '金額', q: '数量', p: '単価', d: '値引' };
