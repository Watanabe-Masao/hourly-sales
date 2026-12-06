// 比べる期間：今の期間を「1日前（前日）」「1週間前（同じ曜日）」「前の同じ日数」にずらす
import type { Dataset } from '../data/importer';
import { viewDays } from './period';

export type CmpMode = 'off' | 'day' | 'prev' | 'wk' | 'dow';
export const CMP_LABEL: Record<CmpMode, string> = { off: 'なし', day: '前日', prev: '前の期間（同じ日数）', wk: '前週（同じ曜日）', dow: '同曜日推移' };
/** ずらす日数：前日＝1日、前週＝7日、前の期間＝期間の暦日数 */
const shiftOf = (mode: CmpMode, span: number) => (mode === 'wk' ? 7 : mode === 'day' ? 1 : span);

const addDays = (ymd: string, n: number) => {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
};

/** 比べる日（データにある日だけ）。暦の日数 span で決める：前の期間＝期間の暦日数だけ前、前週＝7日前 */
export function compareDates(ds: Dataset, pdates: number[], mode: CmpMode): { dates: number[]; want: number } {
  // 同曜日推移は差を出す比較ではなく、並べる日を替えるだけ（viewDays）
  if (mode === 'off' || mode === 'dow' || !pdates.length) return { dates: [], want: 0 };
  const a = ds.dates[pdates[0]].ymd, b = ds.dates[pdates[pdates.length - 1]].ymd;
  const span = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
  const shift = shiftOf(mode, span);
  const idx = new Map(ds.dates.map((d, i) => [d.ymd, i]));
  const out: number[] = [];
  for (const p of pdates) { const j = idx.get(addDays(ds.dates[p].ymd, -shift)); if (j != null) out.push(j); }
  return { dates: out, want: pdates.length };
}

/** 店・日の組を 1 つの数にする（SQL で (store, d) を IN で選ぶため） */
export const SD = 100000;
const sdCache = new WeakMap<object, Set<number>>();
/** 売上のある店・日の組 */
export function storeDays(ds: Dataset): Set<number> {
  let s = sdCache.get(ds.facts);
  if (!s) { s = new Set(); const f = ds.facts; for (let i = 0; i < f.d.length; i++) s.add(f.store[i] * SD + f.d[i]); sdCache.set(ds.facts, s); }
  return s;
}

/**
 * 比べる組：同じ店で、今の日と比べる日の両方に売上がある組だけ。
 * 差・増減率・差の並べ替えは、今の側も比べる側も、この組だけで集計する（片方しかない日で差を作らない）
 */
export function comparePairs(ds: Dataset, pdates: number[], mode: CmpMode, store: number) {
  const { dates } = compareDates(ds, pdates, mode);
  if (!dates.length) return { cur: [] as number[], base: [] as number[], n: 0, want: mode === 'off' ? 0 : pdates.length, have: 0, from: '', to: '' };
  const has = storeDays(ds);
  const idx = new Map(ds.dates.map((d, i) => [d.ymd, i]));
  const a = ds.dates[pdates[0]].ymd, b = ds.dates[pdates[pdates.length - 1]].ymd;
  const shift = shiftOf(mode, Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1);
  const stores = store >= 0 ? [store] : ds.stores.map((_, i) => i);
  const cur: number[] = [], base: number[] = [], days = new Set<number>(), bdays: number[] = [];
  let have = 0;
  for (const s of stores) for (const p of pdates) {
    if (!has.has(s * SD + p)) continue;
    have++;
    const j = idx.get(addDays(ds.dates[p].ymd, -shift));
    if (j == null || !has.has(s * SD + j)) continue;
    cur.push(s * SD + p); base.push(s * SD + j); days.add(p); bdays.push(j);
  }
  bdays.sort((x, y) => x - y);
  return { cur, base, n: days.size, want: pdates.length, have, from: bdays.length ? ds.dates[bdays[0]].label : '', to: bdays.length ? ds.dates[bdays[bdays.length - 1]].label : '' };
}

export const viewDates = (ds: Dataset, v: { period: string; from: number; to: number; cmp?: string }) => viewDays(ds, v);

/** 比（今÷比べる期間）。比べるものがなければ null */
export const ratio = (cur: number, base: number | undefined) => (base && base > 0 && Number.isFinite(cur) ? cur / base : null);
