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

import { dText } from '../lib/period';
describe('日の範囲の表示', () => {
  const ds = { dates: Array.from({ length: 15 }, (_, i) => { const ymd = `2025-12-${String(i + 1).padStart(2, '0')}`; return { ymd, label: `12/${i + 1}(${'日月火水木金土'[new Date(ymd + 'T00:00:00').getDay()]})` }; }) };
  it('続いた日・とびとびの同じ曜日・ばらばら', () => {
    expect(dText(ds, [0, 1, 2])).toBe('12/1(月)〜12/3(水)');
    expect(dText(ds, [5, 12])).toBe('12/6〜12/13の土曜2日');
    expect(dText(ds, [0, 2, 3])).toBe('12/1(月)〜12/4(木)のうち3日');
  });
});

import { dateLabels } from '../data/importer';
describe('日付の表示', () => {
  it('同じ月日が年をまたいで2回出るときだけ年を付ける', () => {
    expect(dateLabels(['2025-12-31', '2026-01-01'])).toEqual(['12/31(水)', '1/1(木)']);
    expect(dateLabels(['2025-12-01', '2026-12-01'])).toEqual(['25/12/1(月)', '26/12/1(火)']);
  });
});

import { viewDays, DOW_MAX } from '../lib/period';
describe('同曜日推移で並べる日', () => {
  const ds = { dates: Array.from({ length: 120 }, (_, i) => { const d = new Date(Date.UTC(2025, 9, 1 + i)); return { ymd: d.toISOString().slice(0, 10), label: '' }; }) } as never;
  it('期間の最後の日と同じ曜日を、さかのぼって古い順に（上限あり）', () => {
    const r = viewDays(ds, { period: 'custom', from: 100, to: 110, cmp: 'dow' });
    expect(r[r.length - 1]).toBe(110);
    expect(r.every((x, i) => i === 0 || x - r[i - 1] === 7)).toBe(true);
    expect(r.length).toBe(DOW_MAX);
    expect(viewDays(ds, { period: 'custom', from: 3, to: 10, cmp: 'off' }).length).toBe(8);
  });
});
