import { describe, expect, it } from 'vitest';
import { lastSale, lsText } from '../ui/LastSale';

describe('最終販売', () => {
  it('商品と店全体の最後に売れた時台', () => {
    const r = lastSale(new Map([[9, 3], [12, 1], [13, 0]]), new Map([[9, 50], [20, 4], [21, 0]]));
    expect(r).toEqual({ item: { kind: 'h', h: 12 }, store: { kind: 'h', h: 20 } });
    expect(lsText(r.item)).toBe('最終販売 12時台');
  });
  it('店の販売はあって商品が無い＝販売記録なし。店の記録も無い＝不明', () => {
    expect(lastSale(new Map(), new Map([[10, 5]])).item.kind).toBe('none');
    expect(lastSale(new Map(), new Map())).toEqual({ item: { kind: 'unknown' }, store: { kind: 'unknown' } });
    expect(lsText({ kind: 'none' })).toBe('販売記録なし');
  });
});
