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
