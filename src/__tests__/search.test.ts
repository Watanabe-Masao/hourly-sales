import { describe, expect, it } from 'vitest';
import { norm, searchNodes } from '../lib/search';

const levels: [string, number, string][][] = [
  [['果物', -1, '01'], ['野菜', -1, '02']],
  [['柑橘', 0, '011'], ['葉物', 1, '021']],
  [['みかん類', 0, '0111'], ['ほうれん草類', 1, '0211']],
  [['温州ミカン　Ｌ', 0, '4900001'], ['ほうれん草', 1, '4900002'], ['みかんゼリー', 0, '4900003']],
];

describe('探す', () => {
  it('そろえ方', () => { expect(norm('ミカン　Ｌ')).toBe('みかんl'); });
  it('ひらがな・カタカナ・全角を区別しない。頭で合うもの、商品が先', () => {
    const r = searchNodes(levels, 'みかん');
    expect(r.hits.map((h) => h.name)).toEqual(['みかんゼリー', 'みかん類', '温州ミカン　Ｌ']);
    expect(r.hits[2].up).toBe('果物 › 柑橘 › みかん類');
  });
  it('空白で区切ると両方を含むもの・コード', () => {
    expect(searchNodes(levels, 'みかん l').hits.map((h) => h.name)).toEqual(['温州ミカン　Ｌ']);
    expect(searchNodes(levels, '4900002').hits.map((h) => h.name)).toEqual(['ほうれん草']);
    expect(searchNodes(levels, '  ').hits).toEqual([]);
  });
  it('同じ並びでは、よく売れているもの', () => {
    const amts = [new Float64Array(2), new Float64Array(2), new Float64Array(2), Float64Array.from([5, 9, 1])];
    expect(searchNodes(levels, 'ほうれん', 60, amts).hits.map((h) => h.name)).toEqual(['ほうれん草', 'ほうれん草類']);
    expect(searchNodes([[], [], [], [['a', -1, '1'], ['a', -1, '2']]], 'a', 60, [new Float64Array(0), new Float64Array(0), new Float64Array(0), Float64Array.from([1, 3])]).hits.map((h) => h.id)).toEqual([1, 0]);
  });
  it('多いときは数だけ', () => { expect(searchNodes(levels, 'ん', 2).more).toBe(3); });
});
