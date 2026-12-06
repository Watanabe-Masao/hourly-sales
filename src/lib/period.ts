// 期間の候補（データにある日付から作る）
import type { Dataset } from '../data/importer';

export type Preset = { key: string; label: string };

const md = (ymd: string) => ({ y: +ymd.slice(0, 4), m: +ymd.slice(5, 7), d: +ymd.slice(8, 10) });

export function presets(ds: Dataset): Preset[] {
  const out: Preset[] = [{ key: 'all', label: '全期間' }];
  const has = (f: (x: ReturnType<typeof md>) => boolean) => ds.dates.some((d) => f(md(d.ymd)));
  if (has((x) => x.m === 12 && x.d >= 24) && has((x) => x.m === 1 && x.d <= 7)) out.push({ key: 'ny', label: '年末年始（12/24〜1/7）' });
  const months = [...new Set(ds.dates.map((d) => d.ymd.slice(0, 7)))];
  months.forEach((m) => out.push({ key: `m:${m}`, label: `${+m.slice(5)}月` }));
  return out;
}

/** 期間に入る日の番号 */
export function periodDates(ds: Dataset, period: string, from = 0, to = 0): number[] {
  const all = ds.dates.map((_, i) => i);
  if (period === 'all') return all;
  if (period === 'ny') return all.filter((i) => { const x = md(ds.dates[i].ymd); return (x.m === 12 && x.d >= 24) || (x.m === 1 && x.d <= 7); });
  if (period.startsWith('m:')) return all.filter((i) => ds.dates[i].ymd.startsWith(period.slice(2)));
  if (period.startsWith('d:')) { const i = +period.slice(2); return i >= 0 && i < all.length ? [i] : all; }
  if (period === 'custom') { const a = Math.max(0, Math.min(from, to)), b = Math.min(all.length - 1, Math.max(from, to)); return all.slice(a, b + 1); }
  return all;
}

export function periodLabel(ds: Dataset, period: string, from = 0, to = 0): string {
  const p = presets(ds).find((x) => x.key === period);
  if (p) return p.label;
  const d = periodDates(ds, period, from, to);
  if (!d.length) return '—';
  const l = (i: number) => ds.dates[i].label.replace(/\(.\)/, '');
  return d.length === 1 ? ds.dates[d[0]].label : `${l(d[0])}〜${l(d[d.length - 1])}`;
}

/**
 * 時台の名前。CSV の「24:00」の列は深夜0時台（翌0〜1時）なので「翌0時台」とする
 */
export const hn = (h: number) => (h >= 24 ? `翌${h - 24}時台` : `${h}時台`);
/** 時台の終わりの時刻（23時台→24時、24時台＝翌0時台→翌1時） */
export const endTime = (h: number) => (h >= 24 ? `翌${h - 23}時` : `${h + 1}時`);
/** 時間帯の表示。終わりは「その時台の終わり」（12時台〜16時台 → 12〜17時） */
export const hourLabel = (h1: number | null, h2: number | null) =>
  h1 == null || h2 == null ? '終日' : h1 === h2 ? hn(h1) : `${h1}〜${endTime(h2)}`;

/** 日の範囲の表示。とびとびの日（曜日だけ集めたときなど）は、そうと分かるように書く */
export function dText(ds: { dates: { label: string; ymd?: string }[] }, d: number[]) {
  if (!d.length) return '—';
  if (d.length === 1) return ds.dates[d[0]].label;
  const a = ds.dates[d[0]].label, b = ds.dates[d[d.length - 1]].label;
  if (d[d.length - 1] - d[0] + 1 === d.length) return `${a}〜${b}`;
  const ws = new Set(d.map((i) => { const y = ds.dates[i].ymd; return y ? new Date(y + 'T00:00:00').getDay() : -1; }));
  const one = ws.size === 1 ? [...ws][0] : -1;
  return one >= 0 ? `${a.replace(/\(.\)/, '')}〜${b.replace(/\(.\)/, '')}の${'日月火水木金土'[one]}曜${d.length}日` : `${a}〜${b}のうち${d.length}日`;
}
/** 時台の並びの表示（全部なら終日） */
export function hLabel(hs: number[], all: number[]) {
  if (hs.length === all.length && hs.every((x, i) => x === all[i])) return '終日';
  return hourLabel(hs[0], hs[hs.length - 1]);
}

/** 同曜日推移で並べる週の数の上限（量が増えても列が増えすぎないように） */
export const DOW_MAX = 13;

/**
 * 表などで使う日。比較が「同曜日推移」なら、選んだ期間の最後の日と同じ曜日の日を、その日までさかのぼって並べる（古い順・最大 DOW_MAX 週）。
 * それ以外は選んだ期間の日
 */
export function viewDays(ds: Dataset, v: { period: string; from: number; to: number; cmp?: string }): number[] {
  const d = periodDates(ds, v.period, v.from, v.to);
  if (v.cmp !== 'dow' || !d.length) return d;
  const end = ds.dates[d[d.length - 1]].ymd, t = Date.parse(end);
  const out: number[] = [];
  for (let i = ds.dates.length - 1; i >= 0 && out.length < DOW_MAX; i--) {
    const x = Date.parse(ds.dates[i].ymd);
    if (x <= t && Math.round((t - x) / 864e5) % 7 === 0) out.push(i);
  }
  return out.reverse();
}
