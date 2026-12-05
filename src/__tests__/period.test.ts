import { describe, it, expect } from 'vitest';
import { hn, endTime, hourLabel } from '../lib/period';

describe('時台の書き方（24:00 の列は深夜0時台）', () => {
  it('時台の名前と終わりの時刻', () => {
    expect(hn(9)).toBe('9時台');
    expect(hn(24)).toBe('翌0時台');
    expect(endTime(23)).toBe('24時');
    expect(endTime(24)).toBe('翌1時');
  });
  it('時間帯の表示', () => {
    expect(hourLabel(null, null)).toBe('終日');
    expect(hourLabel(12, 16)).toBe('12〜17時');
    expect(hourLabel(17, 24)).toBe('17〜翌1時');
    expect(hourLabel(24, 24)).toBe('翌0時台');
  });
});
