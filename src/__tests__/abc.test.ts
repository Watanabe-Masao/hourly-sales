import { describe, it, expect } from 'vitest';
import { abcOf } from '../lib/abc';

describe('ABC', () => {
  it('売上の8割までが A、95%までが B、残りが C（0円は入れない）', () => {
    const r = abcOf([{ id: 1, v: 50 }, { id: 2, v: 30 }, { id: 3, v: 10 }, { id: 4, v: 6 }, { id: 5, v: 4 }, { id: 6, v: 0 }]);
    expect(r.N).toBe(5);
    expect([r.nA, r.nB]).toEqual([2, 4]);
    expect([...r.cls.entries()]).toEqual([[1, 'A'], [2, 'A'], [3, 'B'], [4, 'B'], [5, 'C']]);
  });
});

import { abcActive } from '../lib/abc';
import { buildDataset } from '../data/importer';
import { deptColors, rankColors } from '../ui/SalesTable';
describe('決まり：絞り込みの判定と色', () => {
  it('ABC の絞り込みは商品の階層のときだけ効く（表・帯・見出しで同じ判定）', () => {
    expect(abcActive({ abc: 'A' }, 3)).toBe(true);
    expect(abcActive({ abc: 'A' }, 2)).toBe(false);
    expect(abcActive({ abc: null }, 3)).toBe(false);
  });
  it('部門の色は、表に出ている行に関係なくデータ全体の順位で決まる', () => {
    const r = (dept: [string, string], a: number) => ({ store: '26', ymd: '2026-01-01', label: '1/1', dept, line: ['1', 'l'] as [string, string], cls: ['1', 'c'] as [string, string], item: [dept[0], 'i'] as [string, string], hours: [{ h: 9, q: 1, a, d: 0 }] });
    const ds = buildDataset([r(['1', '野菜'], 100), r(['2', '果物'], 300)], []);
    const m = deptColors(ds);
    // 表に野菜しか出ていなくても、野菜の色は全体の2位の色のまま
    const only = rankColors([{ id: 0, t: [1, 100, 0, 0] }], 0, ds);
    expect(only.get(0)).toBe(m.get(0));
    expect(m.get(1)).not.toBe(m.get(0));
  });
});
