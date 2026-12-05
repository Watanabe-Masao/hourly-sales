import { describe, expect, it } from 'vitest';
import { normChoice, fixSel, selWhere, choiceOf, NOSEL } from '../lib/cond';
import { candidates } from '../ui/CondSheet';
import type { Dataset } from '../data/importer';

// 部門0(野菜)→ライン0(葉物)・1(菌茸)、部門1(果物)→ライン2(柑橘)。クラス：0←ライン0、1,2←ライン1、3←ライン2。商品：0←0、1←1、2←2、3←3
const ds = { levels: [
  [['野菜', -1, '1'], ['果物', -1, '2']],
  [['葉物', 0, '11'], ['菌茸', 0, '12'], ['柑橘', 1, '21']],
  [['ほうれん草', 0, '111'], ['しいたけ', 1, '121'], ['しめじ', 1, '122'], ['みかん', 2, '211']],
  [['a', 0, 'x1'], ['b', 1, 'x2'], ['c', 2, 'x3'], ['d', 3, 'x4']],
] } as unknown as Dataset;

describe('条件（段ごとの選択）', () => {
  it('1つだけ選んだ段は開いている階層に、複数は絞り込みに', () => {
    expect(normChoice(ds, [[0], [0, 1], [], []], 1)).toEqual({ path: [0], sel: [[], [0, 1], [], []], flat: null });
    expect(normChoice(ds, [[0], [1], [], []], 3)).toEqual({ path: [0, 1], sel: NOSEL, flat: 3 });
  });
  it('子だけ選ぶと、親が1つなら親も選んだことに', () => {
    expect(normChoice(ds, [[], [], [1, 2], []], 2).path).toEqual([0, 1]);
    expect(normChoice(ds, [[], [], [0, 3], []], 2)).toEqual({ path: [], sel: [[], [], [0, 3], []], flat: 2 });
  });
  it('親に合わない子は落とす。行は1つだけ選んだ段より上にできない', () => {
    expect(normChoice(ds, [[1], [0, 2], [], []], 0)).toEqual({ path: [1, 2], sel: NOSEL, flat: null });
  });
  it('中へ入ったら、その段の絞り込みを外し、外になった項目を落とす', () => {
    expect(fixSel(ds, [0], [[], [0, 1], [], [0, 3]])).toEqual([[], [0, 1], [], [0]]);
    expect(fixSel(ds, [0, 1], [[], [0, 1], [], []])).toEqual(NOSEL);
    const s = [[], [0], [], []];
    expect(fixSel(ds, [], s)).toBe(s);
  });
  it('候補は上の段で選んだものの下', () => {
    expect(candidates(ds, [[0], [], [], []], 2)).toEqual([0, 1, 2]);
    expect(candidates(ds, [[0], [1], [], []], 3)).toEqual([1, 2]);
    expect(candidates(ds, NOSEL, 1)).toEqual([0, 1, 2]);
  });
  it('SQL と下書き', () => {
    expect(selWhere([[], [0, 1], [], [3]])).toEqual(['line IN (0,1)', 'item IN (3)']);
    expect(choiceOf([0], [[], [0, 1], [], []])).toEqual([[0], [0, 1], [], []]);
  });
});
