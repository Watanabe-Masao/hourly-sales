// データの取得状況：売上の明細とは別に、どの店のどの日を取り込んだか（ファイルが含んでいた期間）を持つ。
// 売上明細だけでは「売れなかった」「休みだった」「まだ取り込んでいない」を見分けられないため（レビュー R03）。
//
// 店×日の状態
//  ・rec  ＝記録あり：その店のその日の明細がある
//  ・none ＝記録なし：取り込んだファイルの期間の中なのに、その店のその日の明細が1つも無い（休業か、売上が無かったか。どちらかは分からない）
//  ・out  ＝未取込：その店のその期間のファイルを取り込んでいない
// 「休」とは言わない（休業の情報は取り込んでいないので）
import type { Dataset } from '../data/importer';
import { SD } from './compare';

/** 1ファイル分の取得範囲（店・ファイルにあった最初の日〜最後の日・時間帯の列の範囲） */
export type Cover = { store: string; from: string; to: string; file: string; h0: number; h1: number; /** 明細から推した（前の版で保存したデータ） */ guess?: boolean };


/** 取得範囲。前の版で保存したデータ（cover が無い）は、店ごとに明細の最初の日〜最後の日とみなす（guess） */
export function coversOf(ds: Dataset): Cover[] {
  if (ds.cover?.length) return ds.cover;
  const lo = new Map<number, number>(), hi = new Map<number, number>();
  const f = ds.facts;
  for (let k = 0; k < f.d.length; k++) {
    const s = f.store[k], d = f.d[k];
    if (!lo.has(s) || d < lo.get(s)!) lo.set(s, d);
    if (!hi.has(s) || d > hi.get(s)!) hi.set(s, d);
  }
  return [...lo.keys()].map((s) => ({ store: ds.stores[s], from: ds.dates[lo.get(s)!].ymd, to: ds.dates[hi.get(s)!].ymd, file: '', h0: ds.hours[0], h1: ds.hours[ds.hours.length - 1], guess: true }));
}

/** 店×日の状態を引く表 */
export type DayState = { rec: Set<number>; covered: Set<number>; state: (store: number, d: number) => 'rec' | 'none' | 'out' };

const cache = new WeakMap<Dataset, DayState>();
export function dayStates(ds: Dataset): DayState {
  const hit = cache.get(ds);
  if (hit) return hit;
  const rec = new Set<number>(), covered = new Set<number>();
  const f = ds.facts;
  for (let k = 0; k < f.d.length; k++) rec.add(f.store[k] * SD + f.d[k]);
  const si = new Map(ds.stores.map((s, i) => [s, i]));
  for (const c of coversOf(ds)) {
    const s = si.get(c.store);
    if (s == null) continue;
    ds.dates.forEach((d, i) => { if (d.ymd >= c.from && d.ymd <= c.to) covered.add(s * SD + i); });
  }
  for (const x of rec) covered.add(x);
  const st: DayState = { rec, covered, state: (s, d) => (rec.has(s * SD + d) ? 'rec' : covered.has(s * SD + d) ? 'none' : 'out') };
  cache.set(ds, st);
  return st;
}

/**
 * 日の状態（店を選んでいなければ、どれかの店で記録があれば rec、どの店も取り込んでいなければ out、そのほかは none）
 */
export function dayState(ds: Dataset, store: number, d: number): 'rec' | 'none' | 'out' {
  const st = dayStates(ds);
  if (store >= 0) return st.state(store, d);
  let any: 'none' | 'out' = 'out';
  for (let s = 0; s < ds.stores.length; s++) { const x = st.state(s, d); if (x === 'rec') return 'rec'; if (x === 'none') any = 'none'; }
  return any;
}

/** 画面の言葉 */
export const DAY_LABEL = { none: '記録なし', out: '未取込' } as const;
export const DAY_NOTE = '記録なし＝取り込んだ期間の中なのに、その日の明細が無い（休業か、売上が無かったかは分かりません）。未取込＝その期間のファイルを取り込んでいない';

/** 新しいファイルが含む期間（店ごと）に入るか */
export function inCovers(next: Cover[]) {
  return (store: string, ymd: string) => next.some((c) => c.store === store && ymd >= c.from && ymd <= c.to);
}

/** 追加で取り込んだときの記録（差し替えた店×日と、その前後の金額） */
export type ImportAudit = { replacedDays: number; before: number; after: number; addedDays: number };

/**
 * 記録のある日の数（1日平均の分母。どの画面も、この関数で数える）。店を選んでいればその店、全店ならどこかの店に記録がある日。
 * 売れなかった日（記録はある）も数える。記録なし・未取込の日は数えない
 */
export function recDays(ds: Dataset, store: number, dates: Iterable<number>): number {
  let n = 0;
  for (const d of dates) if (dayState(ds, store, d) === 'rec') n++;
  return n;
}
