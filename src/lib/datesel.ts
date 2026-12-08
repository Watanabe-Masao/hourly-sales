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
