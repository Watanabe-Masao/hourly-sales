// 数と文の決まり（docs/flows.md「数と文の決まり」）。数・棒・件数はいつも出す記述。
// 「伸びている」「早まった」「〜続けて」のような文は判定なので、ここで決めた線を満たしたときだけ出す。
// 線は結果を見る前に決めて固定する（結果を見て動かさない）。判定は3つ：成り立つ／成り立たない／決められない
import type { Cell } from './agg';

/** 3つの判定 */
export type Verdict = 'yes' | 'no' | 'na';

/** 「〜続けて伸びている」を文にする回数（五分五分でも2回続くのは4回に1回） */
export const RUN_MIN = 3;

/** 対比の行が少なすぎて段階・率の順位を決められない線：どちらかの側で数量がこれ未満 */
export const SMALL_QTY = 5;
/** 同じく：どちらかの側で金額が全体のこの割合未満 */
export const SMALL_SHARE = 0.005;
/** 行が少なすぎて決められないか（a・b：行の A・B、ta・tb：全体の A・B）。片方に無い行はここでは扱わない */
export function tooSmall(a: Cell | undefined, b: Cell | undefined, ta: Cell, tb: Cell): boolean {
  if (!a || !b) return false;
  const q = (c: Cell) => c[0], m = (c: Cell) => c[1];
  return q(a) < SMALL_QTY || q(b) < SMALL_QTY || (m(ta) > 0 && m(a) < m(ta) * SMALL_SHARE) || (m(tb) > 0 && m(b) < m(tb) * SMALL_SHARE);
}

/** 最後に売れた時台が「早まった・遅くなった」と言う線（時間） */
export const LAST_SHIFT = 2;
/** 同じく：両側に要る店×日の数 */
export const LAST_MIN_SD = 3;
/** 最後に売れた時台の動きの判定。d＝A−B（時間）、na・nb＝両側の店×日の数。yes＝動いた、no＝差は線より小さい、na＝店×日が足りない */
export function lastShift(d: number, na: number, nb: number): Verdict {
  if (na < LAST_MIN_SD || nb < LAST_MIN_SD) return 'na';
  return Math.abs(d) >= LAST_SHIFT ? 'yes' : 'no';
}

/** 売れ方の型：点数がこれ未満の店×日は型を決めるのに使わない */
export const SHAPE_MIN_Q = 5;
/** 同じく：型を名乗るのに要る店×日の数 */
export const SHAPE_MIN_DAYS = 5;
/** 同じく：いちばん多い型の日の割合がこれ以上なら、その型と言う（未満なら「日によって違う」） */
export const SHAPE_SHARE = 0.75;

/** 日の状態：同じ店・同じ曜日の真ん中から、この割合を超えて上・下なら「高い・低い」 */
export const STATE_BAND = 0.15;
/** 同じく：比べる同じ店・同じ曜日の日がこれ未満なら決められない */
export const STATE_MIN_DAYS = 4;
