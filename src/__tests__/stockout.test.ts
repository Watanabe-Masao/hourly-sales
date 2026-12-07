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

import { soSummary } from '../lib/stockout';
describe('売り切れの期間まとめ', () => {
  it('疑いのあった日を商品ごとに数え、日数の多い順', () => {
    // 時台 0..4、閉店はいつも 4。商品1は2日とも2で止まる、商品2は1日だけ
    const stop = (q: number): [number, number][] => [[q, q * 10], [q, q * 10], [q, q * 10], [0, 0], [0, 0]];
    const full = (q: number): [number, number][] => Array.from({ length: 5 }, () => [q, q * 10] as [number, number]);
    const days = new Map([
      [0, new Map([[1, stop(10)], [2, stop(10)]])],
      [1, new Map([[1, stop(10)], [2, full(10)]])],
      [2, new Map([[1, full(10)], [2, full(10)]])],
    ]);
    const close = new Map([[0, 4], [1, 4], [2, 4]]);
    const r = soSummary(days, close, [9, 10, 11, 12, 13]);
    expect(r.map((x) => [x.i, x.days])).toEqual([[1, [0, 1]], [2, [0]]]);
  });
  it('日ごとの上位20件に入らない商品も数える。日は日付の順。参照日数', () => {
    const stop = (q: number): [number, number][] => [[q, q * 10], [q, q * 10], [q, q * 10], [0, 0], [0, 0]];
    const full = (q: number): [number, number][] => Array.from({ length: 5 }, () => [q, q * 10] as [number, number]);
    // 25商品。どれも 1 日目と 3 日目に止まり、2 日目はふつう。Map は新しい日から入れる
    const mk = (f: (q: number) => [number, number][]) => new Map(Array.from({ length: 25 }, (_, i) => [i, f(10 + i)] as [number, [number, number][]]));
    const days = new Map([[3, mk(stop)], [2, mk(full)], [1, mk(stop)], [0, mk(full)]]);
    const close = new Map([[0, 4], [1, 4], [2, 4], [3, 4]]);
    const r = soSummary(days, close, [9, 10, 11, 12, 13]);
    expect(r.length).toBe(25);
    expect(r.every((x) => x.days.join() === '1,3')).toBe(true);
    expect(r[0].ref).toBe(3);
  });
});

import { soDaily, stopCounts } from '../lib/stockout';
describe('止まった時台の分布', () => {
  const stop = (q: number, at: number): [number, number][] => Array.from({ length: 5 }, (_, k) => (k <= at ? [q, q * 10] : [0, 0]) as [number, number]);
  const full = (q: number): [number, number][] => Array.from({ length: 5 }, () => [q, q * 10] as [number, number]);
  // 時台 0..4、店全体の最終販売はいつも 4。商品1は 0日目に時台2で、1日目に時台1で止まる。商品2は 0日目だけ時台2で止まる
  const days = new Map([
    [0, new Map([[1, stop(10, 2)], [2, stop(10, 2)]])],
    [1, new Map([[1, stop(10, 1)], [2, full(10)]])],
    [2, new Map([[1, full(10)], [2, full(10)]])],
    [3, new Map([[1, full(10)], [2, full(10)]])],
  ]);
  const close = new Map([[0, 4], [1, 4], [2, 4], [3, 4]]);

  it('日×商品のまま、止まった時台を返す（期間まとめと同じ判定）', () => {
    const { rows } = soDaily(days, close, [9, 10, 11, 12, 13]);
    expect(rows.map((r) => [r.d, r.i, r.L]).sort()).toEqual([[0, 1, 2], [0, 2, 2], [1, 1, 1]]);
    expect(soSummary(days, close, [9, 10, 11, 12, 13]).map((x) => [x.i, x.days])).toEqual([[1, [0, 1]], [2, [0]]]);
  });

  it('日ごと・まとめて（週など）に、時台ごとの件数を数える', () => {
    const { rows } = soDaily(days, close, [9, 10, 11, 12, 13]);
    const byDay = stopCounts(rows, 5, (d) => d);
    expect(byDay.get(0)).toEqual([0, 0, 2, 0, 0]);
    expect(byDay.get(1)).toEqual([0, 1, 0, 0, 0]);
    expect(byDay.has(2)).toBe(false);
    expect(stopCounts(rows, 5, () => 0).get(0)).toEqual([0, 1, 2, 0, 0]);
  });
});
