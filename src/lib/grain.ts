// 並べ方（集計の粒度）：日・週・月（品質基準 v2.0 CA04）。
//
// 決まり
//  ・まとまり（枠）は暦で先に決める。記録の無い日・週・月があっても枠は消さない（枠を消すと、並べる相手と何番目どうしがずれる。UI72-01）
//  ・週は月曜はじまり。範囲の端で暦の日数（週7・月はその月の日数）に足りない枠は「一部」
//  ・枠の値は、その枠の記録のある日の和。記録のある日が無い枠は 0 ではなく「記録なし」（値は呼ぶ側が決める）
//  ・年をまたぐときは、年を書く（UI72-02）
//  ・集計の粒度を変えても、分析の対象・並べる相手・期間・日の対応は変えない（不変条件）
import type { Dataset } from '../data/importer';
import { calendarOfPeriod } from './period';
export { calendarOfPeriod };

export type Grain = 'd' | 'w' | 'm';
export const GRAIN_LABEL: Record<Grain, string> = { d: '日ごと', w: '週ごと', m: '月ごと' };
export type Bucket = {
  key: string; label: string;
  /** 枠に入る暦の日（範囲の中だけ。記録の無い日も入る） */ ymds: string[];
  /** 枠に入る日のうち、データにある日の番号 */ dates: number[];
  /** 暦の日数に足りない（範囲の端） */ partial: boolean;
  /** 暦の日数（日1・週7・月はその月の日数） */ span: number;
};

const addDays = (ymd: string, n: number) => { const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const monday = (ymd: string) => { const t = new Date(ymd + 'T00:00:00Z'); return addDays(ymd, -((t.getUTCDay() + 6) % 7)); };

/**
 * 日の番号の並びを、暦の日の並びにする（期間の指定が手元に無いとき：グラフで絞った日など）。続いた範囲なら最初の日〜最後の日のすべての暦の日（データに無い日も）、
 * とびとびの日（曜日だけ集めた日など）なら、その日だけ
 */
export function calendarOf(ds: Dataset, dates: number[]): string[] {
  const d = [...new Set(dates)].sort((a, b) => a - b);
  if (!d.length) return [];
  if (d[d.length - 1] - d[0] + 1 !== d.length) return d.map((i) => ds.dates[i].ymd);
  const out: string[] = [];
  for (let y = ds.dates[d[0]].ymd, end = ds.dates[d[d.length - 1]].ymd; y <= end; y = addDays(y, 1)) out.push(y);
  return out;
}

/** 暦の日の並びを、枠に分ける（枠は暦で決まる。記録が無くても消さない） */
/** year：年を必ず書く（並べる2つの側で年が違うときなど。UI72b-08） */
export function buckets(ds: Dataset, ymds: string[], g: Grain, year = false): Bucket[] {
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  const ys = [...new Set(ymds)].sort();
  const multi = year || (ys.length > 0 && ys[0].slice(0, 4) !== ys[ys.length - 1].slice(0, 4));
  const md = (y: string, year: boolean) => `${year ? y.slice(0, 4) + '/' : ''}${+y.slice(5, 7)}/${+y.slice(8, 10)}`;
  const m = new Map<string, string[]>();
  for (const y of ys) { const k = g === 'd' ? y : g === 'w' ? monday(y) : y.slice(0, 7); m.set(k, [...(m.get(k) ?? []), y]); }
  return [...m.entries()].map(([k, list]) => {
    const dates = list.map((y) => idx.get(y)).filter((x): x is number => x != null);
    if (g === 'd') { const i = idx.get(k); return { key: k, label: (multi ? k.slice(0, 4) + '/' : '') + (i != null ? ds.dates[i].label : md(k, false)), ymds: list, dates, partial: false, span: 1 }; }
    if (g === 'w') return { key: k, label: `${md(k, multi)}〜${md(addDays(k, 6), false)}`, ymds: list, dates, partial: list.length < 7, span: 7 };
    const days = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).getUTCDate();
    return { key: k, label: multi ? `${k.slice(0, 4)}年${+k.slice(5, 7)}月` : `${+k.slice(5, 7)}月`, ymds: list, dates, partial: list.length < days, span: days };
  });
}

/**
 * 相対の並べる相手（前日・前週・前の期間）の枠：基準の枠に入る日を、そのまま n 日ずらした日を相手の枠にする（UI72b-01）。
 * 相手の暦を別に週・月へ分け直さない（前日を週で見ると、相手の週の切れ目がずれて 1日＋6日に分かれるため）
 */
export function shiftBucket(ds: Dataset, b: Bucket, days: number, year = false): Bucket {
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  const ymds = b.ymds.map((y) => addDays(y, -days));
  const dates = ymds.map((y) => idx.get(y)).filter((x): x is number => x != null);
  const f = (y: string, yr = year) => `${yr ? y.slice(0, 4) + '/' : ''}${+y.slice(5, 7)}/${+y.slice(8, 10)}`;
  // 年を書くとき（2つの側で年が違うとき）は、はじめの日に年を書く（UI72c-05）
  const label = ymds.length === 1 ? (year ? f(ymds[0]) : dates.length ? ds.dates[dates[0]].label : f(ymds[0])) : `${f(ymds[0])}〜${f(ymds[ymds.length - 1], false)}`;
  return { key: b.key, label, ymds, dates, partial: b.partial, span: b.span };
}

// ---------------------------------------------------------------- 表の日別の列（日・週・月）
/**
 * 表の列が日別で、並べ方が週・月のとき：列＝期間の暦の枠（記録の無い枠も列に残す。INV-T01）。
 * 列の番号は枠の何番目。日の番号から列、列から日を引ける。表の集計（列の式）・並べる行・最終販売・マスを開く範囲が、すべてこれを使う
 */
export type DateCols = { keys: number[]; bs: Bucket[]; colOf: Map<number, number> };
// 列の定義は、期間と並べ方が変わったときだけ作る（同じデータ・同じ指定なら作り直さない。UI73-08）
const dcCache = new WeakMap<Dataset, Map<string, DateCols>>();
/**
 * 日・週・月のどれでも、列は期間の暦から作る（日ごとでも、記録の無い日の列を消さない。UI73-03・INV-T01）。
 * 列が日別でなければ null
 */
export function dateCols(ds: Dataset, v: { axis: string; dg?: Grain; period: string; from: number; to: number }): DateCols | null {
  if (v.axis !== 'date') return null;
  const g = v.dg ?? 'd', key = `${g}|${v.period}|${v.from}|${v.to}`;
  let m = dcCache.get(ds);
  if (!m) dcCache.set(ds, (m = new Map()));
  const hit = m.get(key);
  if (hit) return hit;
  const bs = buckets(ds, calendarOfPeriod(ds, v.period, v.from, v.to), g);
  const colOf = new Map<number, number>();
  bs.forEach((b, k) => b.dates.forEach((d) => colOf.set(d, k)));
  const out = { keys: bs.map((_, k) => k), bs, colOf };
  m.set(key, out);
  return out;
}
