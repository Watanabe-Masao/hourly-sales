// 比べる期間：今の期間を「前の同じ日数」または「1週間前（同じ曜日）」にずらす
import type { Dataset } from '../data/importer';
import { periodDates } from './period';

export type CmpMode = 'off' | 'prev' | 'wk';
export const CMP_LABEL: Record<CmpMode, string> = { off: 'なし', prev: '前の期間（同じ日数）', wk: '前週（同じ曜日）' };

const addDays = (ymd: string, n: number) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
};

/** 比べる日（データにある日だけ）。暦の日数 span で決める：前の期間＝期間の暦日数だけ前、前週＝7日前 */
export function compareDates(ds: Dataset, pdates: number[], mode: CmpMode): { dates: number[]; want: number } {
  if (mode === 'off' || !pdates.length) return { dates: [], want: 0 };
  const a = ds.dates[pdates[0]].ymd, b = ds.dates[pdates[pdates.length - 1]].ymd;
  const span = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
  const shift = mode === 'wk' ? 7 : span;
  const idx = new Map(ds.dates.map((d, i) => [d.ymd, i]));
  const out: number[] = [];
  for (const p of pdates) { const j = idx.get(addDays(ds.dates[p].ymd, -shift)); if (j != null) out.push(j); }
  return { dates: out, want: pdates.length };
}

export const viewDates = (ds: Dataset, v: { period: string; from: number; to: number }) => periodDates(ds, v.period, v.from, v.to);

/** 比（今÷比べる期間）。比べるものがなければ null */
export const ratio = (cur: number, base: number | undefined) => (base && base > 0 && Number.isFinite(cur) ? cur / base : null);
