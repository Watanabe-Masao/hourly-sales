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
