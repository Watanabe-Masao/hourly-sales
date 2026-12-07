// 値引のグラフ：いつ（何時台・どの日）値引きしているか、どこで（部門 → ライン → クラス → 商品）値引きしているか。
//  ・値引率＝値引（税抜）÷（売上＋値引）。値引前の売価に対する割合（agg.ts の discRate。表・上の数字と同じ式）
//  ・値引の額は、表と同じく税込の値引（マイナスで入っているので、符号を返して出す）
//  ・売上の少ない時台は率が跳ねやすい（1個を半額にしただけで 50%）。「いちばん高い」は、
//    値引前の売上が、売上のある時台（日）の平均の3割以上あるものから選ぶ。グラフの棒は、そのまま全部出す
//    （全体に対する割合で切ると、日が多いときにほとんどの日が外れてしまうので、平均に対する割合で切る）
import { discRate, type Cell } from './agg';

/** 値引の額（プラスの数にする） */
export const discAmt = (c: Cell): number => Math.max(0, -c[2]);
/** 値引率（%）。出せないとき（売上も値引も無い）は null */
export const discPct = (c: Cell): number | null => { const r = discRate(c); return r == null ? null : r * 100; };
export const pctTxt = (p: number | null): string => (p == null ? '—' : p.toFixed(p < 10 ? 1 : 0) + '%');
/**
 * 値引率の文字。率を出せないときは、理由で分ける：
 *  ・売上も値引も無い → 「—」
 *  ・値引や売上はあるが、差し引きの売上がマイナスなどで割合として読めない → 「算出対象外」（short なら「対象外」。幅の狭い列用）
 */
export function rateOf(c: Cell, short = false): string {
  const p = discPct(c);
  if (p != null) return pctTxt(p);
  return c[1] !== 0 || c[2] !== 0 || c[3] !== 0 ? (short ? '対象外' : '算出対象外') : '—';
}

/** 値引前の売上（率の分母） */
const baseOf = (c: Cell) => c[1] - c[3];

/**
 * 値引率がいちばん高いところ（番号）。値引前の売上が、売上のあるものの平均の min 倍以上あるものから選ぶ。無ければ -1
 */
export function peakRate(cells: Cell[], min = 0.3): number {
  const on = cells.map(baseOf).filter((b) => b > 0);
  const floor = on.length ? (on.reduce((a, b) => a + b, 0) / on.length) * min : 0;
  let best = -1, bp = 0;
  cells.forEach((c, i) => {
    const p = discPct(c);
    if (p == null || p <= 0 || baseOf(c) < floor) return;
    if (p > bp) { bp = p; best = i; }
  });
  return best;
}

/** 値引の額がいちばん多いところ（番号）。無ければ -1 */
export function peakAmt(cells: Cell[]): number {
  let best = -1, ba = 0;
  cells.forEach((c, i) => { const a = discAmt(c); if (a > ba) { ba = a; best = i; } });
  return best;
}
