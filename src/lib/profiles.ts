// 売上・点数・値引に、調査の型（research-frame）を当てたもの。
//  持続型：売れ方の型（商品×店×日で、売れた時台が 長く続く・続く・とびとび・短く固まる）
//  イベント型・時間差型：値引の始まり・山・終わりと、売上の山からのずれ
//  状態型：日の売上を、同じ店・同じ曜日の真ん中と比べた位置（低い・並み・高い）
// 数と図は記述として出す。型の名前・「高い」の印は判定なので、lib/claims.ts の線を満たしたときだけ
import type { Dataset } from '../data/importer';
import type { Cond } from './cond';
import { condWhere, kidLevel, nodeWhere, type Scope } from './scope';
import { inList, LCOL, storeW } from './sql';
import { SD } from './compare';
import { SHAPE_MIN_Q, SHAPE_MIN_DAYS, SHAPE_SHARE, STATE_BAND, STATE_MIN_DAYS } from './claims';

// ---- 持続型：売れ方の型 ----
export type Shape = 'long' | 'cont' | 'gap' | 'short';
export const SHAPE_LABEL: Record<Shape, string> = { long: '長く続く', cont: '続く', gap: 'とびとび', short: '短く固まる' };

/** 1日（店×日）の売れた時台から型を決める。nh：時間帯の数（長く続くの線に使う） */
export function shapeOfDay(hs: number[], nh: number): Shape {
  const s = [...hs].sort((a, b) => a - b), n = s.length, span = s[n - 1] - s[0] + 1;
  if (n >= Math.ceil(nh * 0.75)) return 'long';
  if (span <= 3) return 'short';
  return n / span >= 0.9 ? 'cont' : 'gap';
}

/** 内訳（項目）×店×日×時台の点数。点数のある時台だけ */
export function shapeSql(ds: Dataset, sc: Scope, c: Cond): string {
  const kc = LCOL[kidLevel(sc.node)];
  const w = ['d IN ' + inList(sc.sel.dates), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(sc.node), ...condWhere(ds, c, sc.node)];
  return `SELECT ${kc} AS k, store * ${SD} + d AS sd, h, sum(q)::DOUBLE AS q FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3 HAVING sum(q) > 0`;
}

export type ShapeRow = {
  id: number;
  /** 型。日によって違う（同じ型の日が線未満）か、日が足りなければ null（決められない） */ shape: Shape | null;
  /** 使った店×日の数・いちばん多い型の割合 */ days: number; share: number;
  /** 時台ごとに、売れた日の割合（帯の濃さ） */ hourShare: number[];
};
/** 項目ごとに型を決める。点数が線未満の店×日は使わない */
export function shapes(rows: { k: unknown; sd: unknown; h: unknown; q: unknown }[], hours: number[]): ShapeRow[] {
  const by = new Map<number, Map<number, Map<number, number>>>();
  for (const r of rows) {
    const k = Number(r.k), sd = Number(r.sd);
    let m = by.get(k); if (!m) by.set(k, (m = new Map()));
    let d = m.get(sd); if (!d) m.set(sd, (d = new Map()));
    d.set(Number(r.h), (d.get(Number(r.h)) ?? 0) + Number(r.q));
  }
  const hi = new Map(hours.map((h, i) => [h, i]));
  const out: ShapeRow[] = [];
  for (const [id, m] of by) {
    const cnt: Record<Shape, number> = { long: 0, cont: 0, gap: 0, short: 0 };
    const hc = hours.map(() => 0);
    let days = 0;
    for (const d of m.values()) {
      let q = 0; for (const x of d.values()) q += x;
      if (q < SHAPE_MIN_Q) continue;
      days++;
      cnt[shapeOfDay([...d.keys()], hours.length)]++;
      for (const h of d.keys()) { const i = hi.get(h); if (i != null) hc[i]++; }
    }
    if (!days) continue;
    const [top, n] = (Object.entries(cnt) as [Shape, number][]).sort((a, b) => b[1] - a[1])[0];
    const share = n / days;
    out.push({ id, shape: days >= SHAPE_MIN_DAYS && share >= SHAPE_SHARE ? top : null, days, share, hourShare: hc.map((x) => x / days) });
  }
  return out;
}

// ---- イベント型・時間差型：値引の始まり・山・終わり ----
export type DiscEvent = { first: number; peak: number; last: number; hours: number; salesPeak: number; lag: number };
/** 時台ごとの値引（正の額）と売上から、値引の出来事を出す。値引が無ければ null */
export function discEvent(hours: number[], disc: number[], sales: number[]): DiscEvent | null {
  const on = hours.map((_, i) => i).filter((i) => disc[i] > 0);
  if (!on.length) return null;
  const pk = on.reduce((a, b) => (disc[b] > disc[a] ? b : a));
  let sp = 0; sales.forEach((x, i) => { if (x > sales[sp]) sp = i; });
  return { first: hours[on[0]], peak: hours[pk], last: hours[on[on.length - 1]], hours: on.length, salesPeak: hours[sp], lag: hours[pk] - hours[sp] };
}

// ---- 状態型：日の位置 ----
export type DayState = 'low' | 'mid' | 'high' | null;
/**
 * 日ごとの売上（store×SD+d → 金額）から、同じ店・同じ曜日の真ん中に対する比と位置を出す。
 * 同じ店・同じ曜日の日が線未満なら null（決められない）。比べる相手はデータ全体の同じ曜日（選んだ範囲の外も使う）
 */
export function dayStates(ds: Dataset, amt: Map<number, number>): Map<number, { r: number; st: DayState }> {
  const grp = new Map<string, number[]>();
  for (const [sd, a] of amt) { const st = Math.floor(sd / SD), d = sd % SD; const key = `${st}:${new Date(ds.dates[d].ymd + 'T00:00:00Z').getUTCDay()}`; let g = grp.get(key); if (!g) grp.set(key, (g = [])); g.push(a); }
  const med = new Map<string, number>();
  for (const [k, g] of grp) { const s = [...g].sort((a, b) => a - b), n = s.length; med.set(k, n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2); }
  const out = new Map<number, { r: number; st: DayState }>();
  for (const [sd, a] of amt) {
    const st = Math.floor(sd / SD), d = sd % SD, key = `${st}:${new Date(ds.dates[d].ymd + 'T00:00:00Z').getUTCDay()}`;
    const m = med.get(key)!, n = grp.get(key)!.length, r = m > 0 ? a / m : NaN;
    out.set(sd, { r, st: n < STATE_MIN_DAYS || !Number.isFinite(r) ? null : r > 1 + STATE_BAND ? 'high' : r < 1 - STATE_BAND ? 'low' : 'mid' });
  }
  return out;
}
/** 日の状態の集計：店×日の金額（データ全体。項目・時間帯・条件は今の表と同じ） */
export function dayAmtSql(where: string[]): string {
  return `SELECT store * ${SD} + d AS sd, sum(a)::DOUBLE AS a FROM facts WHERE ${where.join(' AND ')} GROUP BY 1`;
}
