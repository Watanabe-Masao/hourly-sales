// 統計の段階：最終販売の要約（店×日の中央値・真ん中の半分・日ごとの遅い店）と、金額の差の分け方
import { describe, expect, it } from 'vitest';
import { decompose, hourDist, quantileLow } from '../lib/metrics';
import { lastStat, lastOf } from '../lib/lastsale';
import { SD } from '../lib/compare';

const sd = (s: number, d: number) => s * SD + d;

describe('時台の分位点（間を取らない）', () => {
  it('ceil(p×件数) 番目。偶数の中央値は下側', () => {
    expect(quantileLow([14, 15, 16, 19], 0.5)).toBe(15);
    expect(quantileLow([14, 15, 16, 19, 20], 0.5)).toBe(16);
    expect(quantileLow([14, 15, 16, 19], 0.25)).toBe(14);
    expect(quantileLow([14, 15, 16, 19], 0.75)).toBe(16);
    expect(quantileLow([], 0.5)).toBeNull();
  });
  it('4件未満は範囲を出さない（件数不足）。中央値は出す', () => {
    const d = hourDist([18, 12, 20]);
    expect(d.med.v).toBe(18);
    expect(d.q1.why).toBe('few');
    expect(hourDist([]).med.why).toBe('empty');
  });
});

describe('最終販売の要約（レビュー R13 の例）', () => {
  // 12/1：A 15・B 16・C 20、12/2：A 14・B 15・C 19、12/3：A 15・B 16・C 21
  const m = new Map([
    [sd(0, 1), 15], [sd(1, 1), 16], [sd(2, 1), 20],
    [sd(0, 2), 14], [sd(1, 2), 15], [sd(2, 2), 19],
    [sd(0, 3), 15], [sd(1, 3), 16], [sd(2, 3), 21],
  ]);
  it('店×日の中央値は 16時台（典型的な店）。日ごとの遅い店の中央値は 20時台', () => {
    const r = lastStat(m)!;
    expect(r.med).toBe(15 + 1);
    expect(r.st.top).toBe(20);
    expect(r.st.n).toBe(9);
    // 並べると 14,15,15,15,16,16,19,20,21 → 第1四分位 15（3番目）・第3四分位 19（7番目）
    expect([r.st.q1, r.st.q3]).toEqual([15, 19]);
  });
  it('売れなかった店×日は値が無いので数えない（0時台として入らない）', () => {
    expect(lastOf(new Map([[sd(0, 1), 18]]))).toBe(18);
    expect(lastStat(new Map())).toBeNull();
  });
  it('マスの条件（日・店）で絞れる', () => {
    expect(lastOf(m, (x) => Math.floor(x / SD) === 2)).toBe(20);
  });
});

describe('金額の差の分け方（レビュー R08 の例）', () => {
  it('前週 100点×200円、今週 120点×220円：差 6,400円 ＝ 数量 4,200円 ＋ 単価 2,200円', () => {
    const r = decompose(100, 20000, 120, 26400);
    expect(r.diff).toBe(6400);
    expect(r.qty.v).toBe(20 * 210);
    expect(r.price.v).toBe(20 * 110);
    expect(r.qty.v! + r.price.v!).toBe(r.diff);
  });
  it('足すといつも差にちょうどなる（いろいろな値）', () => {
    for (const [q0, a0, q1, a1] of [[3, 1000, 7, 1500], [50, 9000, 41, 9900], [1, 98, 1000, 120000]]) {
      const r = decompose(q0, a0, q1, a1);
      expect(Math.abs(r.qty.v! + r.price.v! - r.diff)).toBeLessThan(1e-6);
    }
  });
  it('数量 0・マイナスがあれば分けない', () => {
    expect(decompose(0, 0, 10, 1000).qty.why).toBe('zero-den');
    expect(decompose(10, 1000, -1, -100).price.why).toBe('negative');
  });
});
