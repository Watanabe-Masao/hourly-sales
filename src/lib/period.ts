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

/**
 * 日の集まりを、期間の指定にする（そのまま同じ日になる形）。全部→全期間、1日→その日、続いている→範囲、とびとび→日の一覧（s:）。
 * 連続した期間に広げない（UIレビュー UI-06：12/1 と 12/8 を選んだら、その2日のまま）
 */
export function datesPeriod(ds: Dataset, dates: number[]): { period: string; from: number; to: number } {
  const d = [...new Set(dates)].sort((a, b) => a - b);
  if (!d.length || d.length === ds.dates.length) return { period: 'all', from: 0, to: 0 };
  if (d.length === 1) return { period: `d:${d[0]}`, from: 0, to: 0 };
  if (d[d.length - 1] - d[0] + 1 === d.length) return { period: 'custom', from: d[0], to: d[d.length - 1] };
  return { period: 's:' + d.join(','), from: 0, to: 0 };
}

/** 期間に入る日の番号 */
export function periodDates(ds: Dataset, period: string, from = 0, to = 0): number[] {
  const all = ds.dates.map((_, i) => i);
  if (period === 'all') return all;
  if (period === 'ny') return all.filter((i) => { const x = md(ds.dates[i].ymd); return (x.m === 12 && x.d >= 24) || (x.m === 1 && x.d <= 7); });
  if (period.startsWith('m:')) return all.filter((i) => ds.dates[i].ymd.startsWith(period.slice(2)));
  if (period.startsWith('d:')) { const i = +period.slice(2); return i >= 0 && i < all.length ? [i] : all; }
  // とびとびの日（曜日だけ集めた日など）。連続した期間に広げない（UIレビュー UI-06）
  if (period.startsWith('s:')) return [...new Set(period.slice(2).split(',').filter((x) => x !== '').map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < all.length).sort((a, b) => a - b);
  // 暦の範囲（はじめ〜おわりの日付で持つ。データに無い日も範囲に入る。UI72b-02）
  if (period.startsWith('r:')) { const [a, b] = period.slice(2).split(':'); return all.filter((i) => ds.dates[i].ymd >= a && ds.dates[i].ymd <= b); }
  if (period === 'custom') { const a = Math.max(0, Math.min(from, to)), b = Math.min(all.length - 1, Math.max(from, to)); return all.slice(a, b + 1); }
  return all;
}

export function periodLabel(ds: Dataset, period: string, from = 0, to = 0): string {
  const p = presets(ds).find((x) => x.key === period);
  if (p) return p.label;
  if (period.startsWith('r:')) { const [a, b] = period.slice(2).split(':'); const f = (y: string) => `${+y.slice(5, 7)}/${+y.slice(8, 10)}`; return a === b ? f(a) : `${f(a)}〜${f(b)}`; }
  const d = periodDates(ds, period, from, to);
  if (!d.length) return '—';
  if (period.startsWith('s:')) return dText(ds, d);
  const l = (i: number) => ds.dates[i].label.replace(/\(.\)/, '');
  return d.length === 1 ? ds.dates[d[0]].label : `${l(d[0])}〜${l(d[d.length - 1])}`;
}

/**
 * 時台の名前。CSV の「24:00」の列は深夜0時台（翌0〜1時）なので「翌0時台」とする
 */
export const hn = (h: number) => (h >= 24 ? `翌${h - 24}時台` : `${h}時台`);
/** 時台の範囲（15〜19時台）。同じなら1つ */
export const hRange = (a: number, b: number) => (a === b ? hn(a) : `${hn(a).replace(/時台$/, '')}〜${hn(b)}`);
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

/** 推移で並べる期間の数の上限（量が増えても列が増えすぎないように） */
export const TREND_MAX = 13;

/** 表などで使う日（選んだ期間の日） */
export function viewDays(ds: Dataset, v: { period: string; from: number; to: number }): number[] {
  return periodDates(ds, v.period, v.from, v.to);
}

/**
 * 推移（④列）：選んだ期間と同じ長さ・同じ曜日の並びのまとまりを、週の単位でさかのぼる。
 * 例：1/25〜1/31（7日）→ 1/18〜1/24、1/11〜1/17 …。1日なら同じ曜日の日、10日なら14日ずつ前。
 * 返すのは [何まとまり前（0＝今の期間）, その日の番号] の並び。古い順。データの始まりより前にかかるまとまりは出さない（最大 TREND_MAX）
 */
/** shift：暦の上で何日さかのぼったか（k × 週の数 × 7） */
export function trendBlocks(ds: Dataset, v: { period: string; from: number; to: number }): { k: number; dates: number[]; shift: number }[] {
  const d = periodDates(ds, v.period, v.from, v.to);
  if (!d.length) return [];
  const a = Date.parse(ds.dates[d[0]].ymd), b = Date.parse(ds.dates[d[d.length - 1]].ymd);
  const span = Math.round((b - a) / 864e5) + 1, step = Math.ceil(span / 7) * 7;
  // さかのぼるのは選んだ日そのもの（とびとびの日なら、同じ並びのとびとびの日。間の日を足さない）
  // さかのぼる日は、期間の暦の日（calendarOfPeriod）。とびとびの日・複数年の年末年始は、その日だけ（間の日を足さない。UI72c-01）
  const offs = calendarOfPeriod(ds, v.period, v.from, v.to).map((y) => Math.round((Date.parse(y) - a) / 864e5));
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  const out: { k: number; dates: number[]; shift: number }[] = [];
  const first = Date.parse(ds.dates[0].ymd);
  for (let k = 0; out.length < TREND_MAX && k < 60; k++) {
    // データの始まりより前にかかるまとまりは、日数が足りず比べられないので出さない
    if (k > 0 && a - k * step * 864e5 < first) break;
    const dates: number[] = [];
    for (const j of offs) { const i = idx.get(new Date(a + (j - k * step) * 864e5).toISOString().slice(0, 10)); if (i != null) dates.push(i); }
    if (dates.length) out.push({ k, dates, shift: k * step });
  }
  return out.reverse();
}

// ---------------------------------------------------------------- 暦（分析の範囲）
const addDaysY = (ymd: string, n: number) => { const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const range = (a: string, b: string) => { const out: string[] = []; for (let y = a; y <= b; y = addDaysY(y, 1)) out.push(y); return out; };

/**
 * 期間の指定から、暦の日の並び（分析の範囲）を作る。欠測で範囲を変えない（INV-T01）。
 * 月＝その月の1日〜末日（データの無い日も）、範囲（custom・r:）＝はじめ〜おわりのすべての日、とびとびの日（s:）＝その日だけ（広げない。INV-T04）、
 * 全期間＝データの最初の日〜最後の日。範囲か選んだ日かは、日の番号ではなく指定で決める（UI72b-02）
 */
export function calendarOfPeriod(ds: Dataset, period: string, from = 0, to = 0): string[] {
  if (!ds.dates.length) return [];
  const y = (i: number) => ds.dates[i].ymd;
  if (period.startsWith('m:')) { const k = period.slice(2), n = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).getUTCDate(); return range(`${k}-01`, `${k}-${String(n).padStart(2, '0')}`); }
  if (period.startsWith('r:')) { const [a, b] = period.slice(2).split(':'); return range(a, b); }
  if (period.startsWith('s:') || period.startsWith('d:')) return periodDates(ds, period).map(y);
  // 年末年始：データにある年のすべての年末年始（12/24〜1/7）をつなぐ。periodDates の 'ny'（すべての年の年末年始）と同じ日の集まり（UI72c-01・INV-T03）
  if (period === 'ny') {
    const yrs = [...new Set(periodDates(ds, 'ny').map((i) => { const f = y(i); return +f.slice(0, 4) - (f.slice(5, 7) === '01' ? 1 : 0); }))].sort((a, b) => a - b);
    return yrs.flatMap((yr) => range(`${yr}-12-24`, `${yr + 1}-01-07`));
  }
  const d = periodDates(ds, period, from, to);
  return d.length ? range(y(d[0]), y(d[d.length - 1])) : [];
}

