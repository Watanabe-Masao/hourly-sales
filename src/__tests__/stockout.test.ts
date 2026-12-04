import { describe, it, expect } from 'vitest';
import { refDates, soCalc, trendDates } from '../lib/stockout';

describe('売り切れの疑い', () => {
  it('参照日：期間の他の日が4日以上ならそれ、なければ前後7日', () => {
    expect(refDates([0, 1, 2, 3, 4], 2, 30)).toEqual([0, 1, 3, 4]);
    expect(refDates([5], 5, 8)).toEqual([0, 1, 2, 3, 4, 6, 7]);
  });
  it('日別推移の日：期間が5日以上ならそれ、なければ前10日〜後3日', () => {
    expect(trendDates([1, 2, 3, 4, 5], 3, 30)).toEqual([1, 2, 3, 4, 5]);
    expect(trendDates([12], 12, 14)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });
  it('閉店の2時間以上前に止まった売れ筋を、取りこぼしの金額順に', () => {
    // 時台 0..5、閉店は 5。商品1は 2 で止まった。ふだんは後半にも売れる
    const day = new Map<number, [number, number][]>([
      [1, [[5, 500], [5, 500], [4, 400], [0, 0], [0, 0], [0, 0]]],
      [2, [[5, 100], [5, 100], [5, 100], [5, 100], [5, 100], [5, 100]]], // 閉店まで売れている
    ]);
    const prof = new Map([[1, [10, 10, 10, 10, 10, 10]], [2, [10, 10, 10, 10, 10, 10]]]);
    const r = soCalc(day, prof, 5);
    expect(r.map((x) => x.i)).toEqual([1]);
    expect(r[0].L).toBe(2);
    expect(r[0].ex).toBeCloseTo(14); // 14点 × 3/3 → q*2=28 の上限内
    expect(r[0].yen).toBeCloseTo(1400);
  });
  it('売れた数が少ない商品や、ふだんも後半に売れない商品は出さない', () => {
    const day = new Map<number, [number, number][]>([[1, [[3, 300], [2, 200], [0, 0], [0, 0], [0, 0]]]]);
    expect(soCalc(day, new Map([[1, [10, 10, 10, 10, 10]]]), 4)).toEqual([]);
    const day2 = new Map<number, [number, number][]>([[1, [[10, 100], [10, 100], [0, 0], [0, 0], [0, 0]]]]);
    expect(soCalc(day2, new Map([[1, [10, 10, 0, 0, 0]]]), 4)).toEqual([]);
  });
  it('2時間の判定は時刻の値で比べる（売上のない時台が抜けていても）', () => {
    // 位置 0..2 が 9,10,13 時。10時台で止まり、閉店は13時台 → 位置の差は1でも、時刻の差は3時間なので出す
    const day = new Map<number, [number, number][]>([[1, [[10, 100], [10, 100], [0, 0]]]]);
    const prof = new Map([[1, [10, 10, 10]]]);
    expect(soCalc(day, prof, 2)).toEqual([]);
    expect(soCalc(day, prof, 2, [9, 10, 13]).map((r) => r.i)).toEqual([1]);
  });
});
