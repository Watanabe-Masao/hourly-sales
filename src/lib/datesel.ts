// 期間の正本（DateSelection。UI72c-02・UI73-07）
//
// 期間は、意味の違う3つを別々に持つ。画面はこの3つを読むだけで、日の番号の並びから「範囲か、選んだ日か」を推測しない。
//   1. 暦の上で指定した期間（span）：月・範囲・年末年始など。はじめ〜おわりの暦の日。データの有無で変えない
//   2. 明示的に選んだ日（picked）：とびとびの日（曜日だけ集めた日など）。範囲の指定なら null
//   3. 取得できた日（dates）：分析の範囲（calendar）のうち、取り込んだデータにある日（ds.dates の番号）
// 分析の範囲（calendar）＝ 選んだ日があればその日、無ければ span のすべての暦の日。欠けた日（missing）＝ calendar のうちデータに無い日。
// 店ごとに記録があるかどうか（記録なし・販売ゼロ）は coverage.ts が決める。ここでは「取り込んだかどうか」までを持つ
import type { Dataset } from '../data/importer';
import { calendarOfPeriod, datesPeriod, periodDates } from './period';

export type Span = { from: string; to: string };
export type DateSpec = { period: string; from: number; to: number };

export type DateSelection = {
  /** 期間の指定（View の period・from・to と同じ形。保存・比較・指定の画面への受け渡しに使う） */ spec: DateSpec;
  /** 1. 暦の上で指定した期間（年末年始は年ごとに1つ） */ span: Span[];
  /** 2. 明示的に選んだ日（暦の日）。範囲の指定なら null */ picked: string[] | null;
  /** 分析の範囲：選んだ日、または span のすべての暦の日（データの無い日も入る） */ calendar: string[];
  /** 3. 取得できた日：calendar のうち、取り込んだデータにある日の番号（古い順） */ dates: number[];
  /** calendar のうち、取り込んだデータに無い日（未取込・休みなど） */ missing: string[];
};

const spansOf = (ymds: string[]): Span[] => {
  const out: Span[] = [];
  const next = (y: string) => { const t = new Date(y + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  for (const y of ymds) { const l = out[out.length - 1]; if (l && next(l.to) === y) l.to = y; else out.push({ from: y, to: y }); }
  return out;
};

/** 期間の指定から（表・指定の画面が使う、ふつうの入口） */
export function selOfSpec(ds: Dataset, spec: DateSpec): DateSelection {
  const sp = { period: spec.period, from: spec.from ?? 0, to: spec.to ?? 0 };
  const calendar = calendarOfPeriod(ds, sp.period, sp.from, sp.to);
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  // 選んだ日（s:）は、選んだ日そのもの。データにある日として指定されるので、取得できた日は periodDates と同じ
  const picked = sp.period.startsWith('s:') ? calendar : null;
  const dates = sp.period.startsWith('s:') || sp.period.startsWith('d:') ? periodDates(ds, sp.period, sp.from, sp.to) : calendar.map((y) => idx.get(y)).filter((i): i is number => i != null);
  const span = picked ? (picked.length ? [{ from: picked[0], to: picked[picked.length - 1] }] : []) : spansOf(calendar);
  return { spec: sp, span, picked, calendar, dates, missing: calendar.filter((y) => !idx.has(y)) };
}

/** 表の指定（View）から。画面は期間の意味をここから読む */
export const selOfView = (ds: Dataset, v: DateSpec): DateSelection => selOfSpec(ds, v);

/** 暦の範囲から（グラフの枠や棒をまとめて絞ったとき。はじめ〜おわりのすべての暦の日） */
export const selRange = (ds: Dataset, from: string, to: string): DateSelection =>
  selOfSpec(ds, { period: `r:${from <= to ? from : to}:${from <= to ? to : from}`, from: 0, to: 0 });

/**
 * 日の番号の集まりから（日を1つずつ選んだとき：カレンダーで日をタップ、曜日の列など）。
 * 範囲にするか選んだ日のままにするかは datesPeriod の1か所で決める（続いていれば範囲、とびとびならその日だけ。UI-06）
 */
export const selDates = (ds: Dataset, dates: number[]): DateSelection => selOfSpec(ds, datesPeriod(ds, dates));

/** 2つの選び方が同じ分析の範囲か（指定の書き方の違いは問わない） */
export const sameSel = (a: DateSelection, b: DateSelection) => a.calendar.join() === b.calendar.join() && a.dates.join() === b.dates.join();

/** 選んだ日（暦の日）を、取り込んだ日の番号で指定にする。データに無い日は選べない（選んだ日は「データにある日」として持つ） */
const pickedSpec = (ds: Dataset, ymds: string[]): DateSpec => {
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  const d = [...new Set(ymds.map((y) => idx.get(y)).filter((i): i is number => i != null))].sort((a, b) => a - b);
  return d.length === 1 ? { period: `d:${d[0]}`, from: 0, to: 0 } : { period: 's:' + d.join(','), from: 0, to: 0 };
};

/**
 * 親の分析の範囲の一部（列の枠・グラフで絞った棒・曜日の行など）。暦の日で受け取る。
 * 親が範囲の指定で、受け取った日が親の暦の中で続いていれば範囲（データの無い日も入る）。親が選んだ日か、とびとびなら選んだ日
 */
export function selSub(ds: Dataset, parent: DateSelection, ymds: string[]): DateSelection {
  const pos = new Map(parent.calendar.map((y, i) => [y, i]));
  const ys = [...new Set(ymds)].filter((y) => pos.has(y)).sort();
  if (!ys.length) return selOfSpec(ds, { period: 's:', from: 0, to: 0 });
  const run = pos.get(ys[ys.length - 1])! - pos.get(ys[0])! + 1 === ys.length;
  return !parent.picked && run ? selRange(ds, ys[0], ys[ys.length - 1]) : selOfSpec(ds, pickedSpec(ds, ys));
}
/** 日の番号で受け取る一部（データにある日だけを指すとき） */
export const selSubDates = (ds: Dataset, parent: DateSelection, dates: number[]): DateSelection => selSub(ds, parent, dates.map((i) => ds.dates[i].ymd));

/** 暦の上で n 日ずらす（推移の前のまとまり）。範囲はそのままずらし、選んだ日は選んだ日をずらす */
export function selShift(ds: Dataset, sel: DateSelection, n: number): DateSelection {
  if (!n) return sel;
  const sh = (y: string) => { const t = new Date(y + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  if (!sel.picked && sel.span.length === 1) return selRange(ds, sh(sel.span[0].from), sh(sel.span[0].to));
  return selOfSpec(ds, pickedSpec(ds, sel.calendar.map(sh)));
}

/** 親の暦の、はじめ〜おわりの日（グラフの棒をまとめて絞ったとき）。親が範囲なら範囲、選んだ日なら、その間の選んだ日 */
export function selSpan(ds: Dataset, parent: DateSelection, from: string, to: string): DateSelection {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return selSub(ds, parent, parent.calendar.filter((y) => y >= a && y <= b));
}
