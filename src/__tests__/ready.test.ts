// 表の数字・見出し・操作は、いつも同じ指定の集計に属する（UI73b-01・T73b-01〜04）
import { describe, expect, it } from 'vitest';
import { readyOf } from '../ui/useTable';

const ok = { stale: false, error: null }, busy = { stale: true, error: null }, bad = { stale: false, error: 'x' };
describe('集計がそろったか', () => {
  it('表・並べる相手・項目を並べる行が、どれも新しいときだけ', () => {
    expect(readyOf(ok, undefined, ok)).toBe(true);
    expect(readyOf(ok, ok, ok)).toBe(true);
  });
  it('T73b-01・03 表が集計中なら、上の帯・マスを開くは止める', () => expect(readyOf(busy, undefined, ok)).toBe(false));
  it('T73b-02 並べる相手か項目の行だけが集計中でも、差は出さない', () => {
    expect(readyOf(ok, busy, ok)).toBe(false);
    expect(readyOf(ok, undefined, busy)).toBe(false);
  });
  it('T73b-04 失敗したら、前の結果を今の数字として扱わない', () => {
    expect(readyOf(bad, undefined, ok)).toBe(false);
    expect(readyOf(ok, bad, ok)).toBe(false);
  });
});
