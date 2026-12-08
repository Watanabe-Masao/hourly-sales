// 並べ方（集計の粒度）：日・週・月（品質基準 v2.0 CA04）。
//
// 決まり
//  ・まとまり（枠）は暦で先に決める。記録の無い日・週・月があっても枠は消さない（枠を消すと、並べる相手と何番目どうしがずれる。UI72-01）
//  ・週は月曜はじまり。範囲の端で暦の日数（週7・月はその月の日数）に足りない枠は「一部」
//  ・枠の値は、その枠の記録のある日の和。記録のある日が無い枠は 0 ではなく「記録なし」（値は呼ぶ側が決める）
//  ・年をまたぐときは、年を書く（UI72-02）
//  ・集計の粒度を変えても、分析の対象・並べる相手・期間・日の対応は変えない（不変条件）
import type { Dataset } from '../data/importer';
import { selOfView } from './datesel';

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
  return mapBucket(ds, b, (y) => addDays(y, -days), year);
}
/**
 * 基準の枠に対応する相手の枠：基準の枠の日を、日の対応（前週ならずらす、同じ日数の期間なら i 番目の日）で写したもの。
 * 日・週・月を切り替えても、日の対応は変えない（相手の暦で枠を作り直さない。UI72b-01・UI76-02）
 */
export function mapBucket(ds: Dataset, b: Bucket, f: (y: string) => string | null, year = false): Bucket {
  const idx = new Map(ds.dates.map((x, i) => [x.ymd, i]));
  const ymds = b.ymds.map(f).filter((y): y is string => !!y);
  const dates = ymds.map((y) => idx.get(y)).filter((x): x is number => x != null);
  const fm = (y: string, yr = year) => `${yr ? y.slice(0, 4) + '/' : ''}${+y.slice(5, 7)}/${+y.slice(8, 10)}`;
  if (!ymds.length) return { key: b.key, label: '—', ymds, dates, partial: b.partial, span: b.span };
  const sorted = [...ymds].sort();
  // 年を書くとき（2つの側で年が違うとき）は、はじめの日に年を書く（UI72c-05）
  // とびとびの日を対応させた枠は、はじめ〜おわりで書かない（間の日が入っているように見えるため）。「〜のうちN日」
  const run = (Date.parse(sorted[sorted.length - 1]) - Date.parse(sorted[0])) / 864e5 + 1 === new Set(sorted).size;
  const label = ymds.length === 1 ? (year ? fm(ymds[0]) : dates.length ? ds.dates[dates[0]].label : fm(ymds[0])) : run ? `${fm(sorted[0])}〜${fm(sorted[sorted.length - 1], false)}` : `${fm(sorted[0])}〜${fm(sorted[sorted.length - 1], false)}のうち${new Set(sorted).size}日`;
  return { key: b.key, label, ymds, dates, partial: b.partial, span: b.span };
}

// ---------------------------------------------------------------- 表の日別の列（日・週・月）
/**
 * 表の列が日別で、並べ方が週・月のとき：列＝期間の暦の枠（記録の無い枠も列に残す。INV-T01）。
 * 列の番号は枠の何番目。日の番号から列、列から日を引ける。表の集計（列の式）・並べる行・最終販売・マスを開く範囲が、すべてこれを使う
 */
export type DateCols = { keys: number[]; bs: Bucket[]; colOf: Map<number, number>; /** 期間から決めた並べ方 */ g: Grain };

/**
 * 並べ方は期間の長さで決める（日・週・月を利用者にボタンで選ばせない。意味の無い選択肢を出さない）。
 * 枠が多くなりすぎない、いちばん細かい並べ方：31日以内なら日、週の枠が16以内なら週、それより長ければ月。
 * 1日だけなら日（週・月にまとめても1つの枠にしかならない）
 */
export function autoGrain(ds: Dataset, ymds: string[]): Grain {
  const n = new Set(ymds).size;
  if (n <= 31) return 'd';
  return buckets(ds, ymds, 'w').length <= 16 ? 'w' : 'm';
}
// 列の定義は、期間と並べ方が変わったときだけ作る（同じデータ・同じ指定なら作り直さない。UI73-08）
const dcCache = new WeakMap<Dataset, Map<string, DateCols>>();
/**
 * 日・週・月のどれでも、列は期間の暦から作る（日ごとでも、記録の無い日の列を消さない。UI73-03・INV-T01）。
 * 列が日別でなければ null
 */
export function dateCols(ds: Dataset, v: { axis: string; dg?: Grain; period: string; from: number; to: number }): DateCols | null {
  if (v.axis !== 'date') return null;
  const key = `${v.dg ?? ''}|${v.period}|${v.from}|${v.to}`;
  let m = dcCache.get(ds);
  if (!m) dcCache.set(ds, (m = new Map()));
  const hit = m.get(key);
  if (hit) return hit;
  // 見るの表の日付の列は、いつも日ごと（範囲の中の内訳）。週・月にまとめて並べるのは推移のもの（見るに時間の流れを混ぜない）
  const cal = selOfView(ds, v).calendar, g = v.dg ?? 'd';
  const bs = buckets(ds, cal, g);
  const colOf = new Map<number, number>();
  bs.forEach((b, k) => b.dates.forEach((d) => colOf.set(d, k)));
  const out = { keys: bs.map((_, k) => k), bs, colOf, g };
  m.set(key, out);
  return out;
}
