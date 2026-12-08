// B のグラフ：縦の目盛りの上の端（きりのよい数に切り上げる）
import { describe, expect, it } from 'vitest';
import { niceMax } from '../ui/panel/GraphB';

describe('目盛りの上の端', () => {
  it('1・2・2.5・5 × 10 のべきに切り上げる', () => {
    expect(niceMax(7352)).toBe(10000);
    expect(niceMax(2333)).toBe(2500);
    expect(niceMax(1800)).toBe(2000);
    expect(niceMax(4200)).toBe(5000);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0.3)).toBe(0.5);
  });
  it('0 や負の数でも割り算できる値を返す', () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(-5)).toBe(1);
  });
});

import { marksOf } from '../ui/panel/GraphB';
describe('帯の印（30・50・80%に届く時台と、最後に売れた時台）', () => {
  it('左から足していって、初めて届いた時台に印', () => {
    // 合計100：10,20,30,20,20 → 累積 10,30,60,80,100
    const m = marksOf([10, 20, 30, 20, 20], [10, 20, 30, 20, 20]);
    expect([...m.at.entries()]).toEqual([[1, [30]], [2, [50]], [3, [80]]]);
    expect(m.last).toBe(4);
  });
  it('同じ時台に2つ以上届くこともある。売れていない時台のあとは数えない', () => {
    const m = marksOf([0, 90, 10, 0, 0], [0, 90, 10, 0, 0]);
    expect(m.at.get(1)).toEqual([30, 50, 80]);
    expect(m.last).toBe(2);
  });
  it('売上が無ければ印は無い', () => {
    const m = marksOf([0, 0, 0], [0, 0, 0]);
    expect(m.at.size).toBe(0);
    expect(m.last).toBe(-1);
  });
});
