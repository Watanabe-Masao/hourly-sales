// 期間の正本（DateSelection。UI72c-02・UI73-07）
//
// 期間は、意味の違う3つを別々に持つ。画面はこの3つを読むだけで、日の番号の並びから「範囲か、選んだ日か」を推測しない。
//   1. 暦の上で指定した期間（span）：月・範囲・年末年始など。はじめ〜おわりの暦の日。データの有無で変えない
//   2. 明示的に選んだ日（picked）：とびとびの日（曜日だけ集めた日など）。範囲の指定なら null
//   3. 取得できた日（dates）：分析の範囲（calendar）のうち、取り込んだデータにある日（ds.dates の番号）
// 分析の範囲（calendar）＝ 選んだ日があればその日、無ければ span のすべての暦の日。欠けた日（missing）＝ calendar のうちデータに無い日。
// 不変条件：データの有無で、指定した分析の範囲（calendar）を変えない。欠けると取得できた日が減るだけ（UI75）。
// 店ごとに記録があるかどうか（記録なし・販売ゼロ）は coverage.ts が決める。ここでは「取り込んだかどうか」までを持つ
import type { Dataset } from '../data/importer';
import { calendarOfPeriod, periodDates, periodLabel } from './period';

export type Span = { from: string; to: string };
export type DateSpec = { period: string; from: number; to: number };

export type DateSelection = {
  /** 何を見たいか：全期間・暦の範囲（1つ以上）・選んだ日 */ kind: 'all' | 'ranges' | 'dates';
  /** 期間の指定（View の period・from・to と同じ形。保存・比較・指定の画面への受け渡しに使う） */ spec: DateSpec;
  /** 1. 暦の上で指定した期間（範囲の指定のとき。年末年始は年ごとに1つ）。選んだ日のときは空 */ span: Span[];
  /** 2. 明示的に選んだ日（暦の日。データに無い日も選んだまま）。範囲の指定なら null */ picked: string[] | null;
  /** 分析の範囲：選んだ日、または span のすべての暦の日（データの無い日も入る） */ calendar: string[];
  /** 3. 取得できた日：calendar のうち、取り込んだデータにある日の番号（古い順） */ dates: number[];
  /** calendar のうち、取り込んだデータに無い日（未取込・休みなど） */ missing: string[];
};

const next = (y: string, n = 1) => { const t = new Date(y + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
/** 暦の上で続いている日ごとに範囲にまとめる */
const spansOf = (ymds: string[]): Span[] => {
  const out: Span[] = [];
  for (const y of ymds) { const l = out[out.length - 1]; if (l && next(l.to) === y) l.to = y; else out.push({ from: y, to: y }); }
  return out;
};
const rSpec = (sp: Span[]): DateSpec => ({ period: 'r:' + sp.map((x) => `${x.from}:${x.to}`).join(';'), from: 0, to: 0 });
const ySpec = (ys: string[]): DateSpec => ({ period: 'y:' + [...new Set(ys)].sort().join(','), from: 0, to: 0 });

/** 期間の指定から（表・指定の画面が使う、ふつうの入口） */
export function selOfSpec(ds: Dataset, spec: DateSpec): DateSelection {
  const sp = { period: spec.period, from: spec.from ?? 0, to: spec.to ?? 0 };
  const calendar = calendarOfPeriod(ds, sp.period, sp.from, sp.to);
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  // 選んだ日：y:（暦の日）と、前からの s:（日の番号）
  const isPick = sp.period.startsWith('y:') || sp.period.startsWith('s:');
  const picked = isPick ? calendar : null;
  const dates = sp.period.startsWith('s:') || sp.period.startsWith('d:') ? periodDates(ds, sp.period, sp.from, sp.to) : calendar.map((y) => idx.get(y)).filter((i): i is number => i != null);
  return { kind: sp.period === 'all' ? 'all' : isPick ? 'dates' : 'ranges', spec: sp, span: picked ? [] : spansOf(calendar), picked, calendar, dates, missing: calendar.filter((y) => !idx.has(y)) };
}

/** 表の指定（View）から。画面は期間の意味をここから読む */
export const selOfView = (ds: Dataset, v: DateSpec): DateSelection => selOfSpec(ds, v);

/** 暦の範囲から（グラフの枠や棒をまとめて絞ったとき。はじめ〜おわりのすべての暦の日） */
export const selRange = (ds: Dataset, from: string, to: string): DateSelection =>
  selOfSpec(ds, rSpec([from <= to ? { from, to } : { from: to, to: from }]));

/** 暦の日を選んだまま（範囲に直さない。データに無い日も選んだまま。UI75-01・05） */
export const selPicked = (ds: Dataset, ymds: string[]): DateSelection => selOfSpec(ds, ySpec(ymds));

/** 日の番号で選んだ日（曜日の行・カレンダーで1日ずつ選んだ日）。番号が続いていても範囲に直さない（UI75-05）。0日は0日のまま（UI75-03） */
export const selDates = (ds: Dataset, dates: number[]): DateSelection => selPicked(ds, dates.map((i) => ds.dates[i].ymd));

/** 分析の範囲（暦の日）が同じか。書き方（月・範囲・選んだ日）の違いは問わない */
export const sameTarget = (a: DateSelection, b: DateSelection) => a.calendar.join() === b.calendar.join();
/** 指定の仕方まで同じか（表へ移すときに、書き方を変えたかどうか。UI75-07） */
export const sameSpec = (a: DateSelection, b: DateSelection) => a.spec.period === b.spec.period && a.spec.from === b.spec.from && a.spec.to === b.spec.to;

/** 見出し：指定した暦から作る（取得できた日から作らない。UI75-06） */
export const selLabel = (ds: Dataset, s: DateSelection) => periodLabel(ds, s.spec.period, s.spec.from, s.spec.to);

/**
 * 親の分析の範囲の一部（列の枠・グラフで絞った棒・曜日の行など）。暦の日で受け取り、親の範囲との積だけを持つ（外の日を足さない）。
 * 親が範囲の指定なら、暦の上で続いた日ごとの範囲（複数の範囲は複数のまま。年末年始を1つの長い範囲にしない。UI75-02）。
 * 親が選んだ日なら、選んだ日のまま
 */
export function selSub(ds: Dataset, parent: DateSelection, ymds: string[]): DateSelection {
  const inP = new Set(parent.calendar);
  const ys = [...new Set(ymds)].filter((y) => inP.has(y)).sort();
  if (parent.picked || !ys.length) return selPicked(ds, ys);
  return selOfSpec(ds, rSpec(spansOf(ys)));
}
/** 親の範囲から選んだ日だけ（同じ曜日の日など）。親の範囲との積で、データに無い日も選んだまま（UI75b-03・INV-D05） */
export const selPickSub = (ds: Dataset, parent: DateSelection, ymds: string[]): DateSelection => {
  const inP = new Set(parent.calendar);
  return selPicked(ds, ymds.filter((y) => inP.has(y)));
};
/** 日の番号で受け取る一部（曜日の行など、データにある日を指すとき）。とびとびの日は選んだ日 */
export const selSubDates = (ds: Dataset, parent: DateSelection, dates: number[]): DateSelection => {
  const ys = dates.map((i) => ds.dates[i].ymd);
  const run = spansOf([...new Set(ys)].sort()).length === 1;
  return run ? selSub(ds, parent, ys) : selPicked(ds, ys.filter((y) => parent.calendar.includes(y)));
};

/** 暦の上で n 日ずらす（推移の前のまとまり・前週など）。範囲は範囲のまま、選んだ日は選んだ日をずらす（データに無い日も残す。UI75-01） */
export function selShift(ds: Dataset, sel: DateSelection, n: number): DateSelection {
  if (!n) return sel;
  if (sel.picked) return selPicked(ds, sel.picked.map((y) => next(y, n)));
  return selOfSpec(ds, rSpec(sel.span.map((x) => ({ from: next(x.from, n), to: next(x.to, n) }))));
}

/** 親の暦の、はじめ〜おわりの日（グラフの棒をまとめて絞ったとき）。親の範囲との積 */
export function selSpan(ds: Dataset, parent: DateSelection, from: string, to: string): DateSelection {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return selSub(ds, parent, parent.calendar.filter((y) => y >= a && y <= b));
}

const validYmd = (y: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(y)) return false; const t = new Date(y + 'T00:00:00Z'); return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === y; };

/**
 * 期間の指定を解いて、暦の日の書き方（all・ny・m:・r:・y:）にそろえる（1か所。UI75b-06・08）。
 * 日の番号の書き方（d:・s:・custom）は、その番号が指すデータ（ds）の暦の日に直す。
 * 暦として正しくない指定は error を返す（黙って全期間にしない）。データが無いだけの指定は、そのまま正しい（INV-D01・D03）
 */
export function normSpec(ds: Dataset, spec: DateSpec): { spec: DateSpec } | { error: string } {
  const p = spec.period, ok = (period: string) => ({ spec: { period, from: 0, to: 0 } });
  const ymdOf = (i: number) => (Number.isInteger(i) && i >= 0 && i < ds.dates.length ? ds.dates[i].ymd : null);
  if (p === 'all' || p === 'ny') return ok(p);
  if (p.startsWith('m:')) return /^\d{4}-(0[1-9]|1[0-2])$/.test(p.slice(2)) ? ok(p) : { error: `月の指定（${p.slice(2)}）が読めません` };
  if (p.startsWith('r:')) {
    const parts = p.slice(2).split(';').map((x) => x.split(':'));
    if (!parts.length || parts.some((x) => x.length !== 2 || !validYmd(x[0]) || !validYmd(x[1]))) return { error: `日付の範囲（${p.slice(2)}）が読めません` };
    const ys = parts.flatMap(([a, b]) => { const [lo, hi] = a <= b ? [a, b] : [b, a]; const out: string[] = []; for (let y = lo; y <= hi; y = next(y)) out.push(y); return out; });
    return ok(rSpec(spansOf([...new Set(ys)].sort())).period);
  }
  if (p.startsWith('y:')) {
    const ys = p.slice(2).split(',').filter((x) => x !== '');
    return ys.every(validYmd) ? ok(ySpec(ys).period) : { error: `選んだ日（${p.slice(2)}）が読めません` };
  }
  if (p.startsWith('d:')) { const y = ymdOf(Number(p.slice(2))); return y ? ok(`r:${y}:${y}`) : { error: '保存していた日が、今のデータの日と結びつけられません' }; }
  if (p.startsWith('s:')) {
    const ys = p.slice(2).split(',').filter((x) => x !== '').map((x) => ymdOf(Number(x)));
    return ys.every((y) => y) ? ok(ySpec(ys as string[]).period) : { error: '保存していた日が、今のデータの日と結びつけられません' };
  }
  if (p === 'custom') { const a = ymdOf(Math.min(spec.from, spec.to)), b = ymdOf(Math.max(spec.from, spec.to)); return a && b ? ok(`r:${a}:${b}`) : { error: '保存していた範囲が、今のデータの日と結びつけられません' }; }
  return { error: `期間の指定（${p}）が読めません` };
}
