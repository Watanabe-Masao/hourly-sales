// 値引のグラフ：額と率、いちばん高いところの選び方（売上の少ない時台で率が跳ねても、そこを「いちばん」としない）
import { describe, expect, it } from 'vitest';
import { discAmt, discPct, pctTxt, peakAmt, peakRate } from '../lib/disc';
import type { Cell } from '../lib/agg';

// [数量, 金額, 値引（税込・マイナス）, 値引（税抜・マイナス）]
const c = (a: number, d: number): Cell => [1, a, -d * 1.08, -d];

describe('値引の額と率', () => {
  it('額はプラスの数にする。率は 値引（税抜）÷（売上＋値引）', () => {
    expect(discAmt(c(900, 100))).toBeCloseTo(108);
    expect(discPct(c(900, 100))).toBeCloseTo(10);
    expect(discPct([0, 0, 0, 0])).toBeNull();
    expect(discAmt([1, 100, 0, 0])).toBe(0);
  });
  it('率の文字：10%未満は小数1桁', () => {
    expect([pctTxt(3.14), pctTxt(12.6), pctTxt(null)]).toEqual(['3.1%', '13%', '—']);
  });
});

describe('いちばん高いところ', () => {
  it('売上の少ない時台は、率が高くても選ばない', () => {
    // 3つめは 100円を半額（率は50%）だが、ほかの時台（値引前 10,000円ずつ）に比べて、ごく小さい
    const cells = [c(9000, 1000), c(9500, 500), c(50, 50)];
    expect(peakRate(cells)).toBe(0);      // 10% の時台
    expect(peakRate(cells, 0)).toBe(2);   // 足切りをしなければ、50% の時台
    expect(peakAmt(cells)).toBe(0);
  });
  it('日が多くても、ふつうの大きさの日は選べる（全体に対する割合では切らない）', () => {
    const cells = Array.from({ length: 62 }, (_, i) => c(9000, i === 40 ? 400 : 100)); // どの日も、全体の 1.6% ほど
    expect(peakRate(cells)).toBe(40);
  });
  it('値引が無ければ -1', () => {
    expect(peakRate([c(100, 0), c(200, 0)])).toBe(-1);
    expect(peakAmt([c(100, 0)])).toBe(-1);
    expect(peakRate([])).toBe(-1);
  });
});
