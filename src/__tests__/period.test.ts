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

import { trendBlocks } from '../lib/period';
describe('推移のまとまり', () => {
  const ds = { dates: Array.from({ length: 120 }, (_, i) => { const d = new Date(Date.UTC(2025, 9, 1 + i)); return { ymd: d.toISOString().slice(0, 10), label: '' }; }) } as never;
  it('7日以上は週別：最後の日から7日ずつ前。古い順・8週まで', () => {
    const r = trendBlocks(ds, { period: 'custom', from: 104, to: 110 });
    expect(r[r.length - 1]).toMatchObject({ k: 0, dates: [104, 105, 106, 107, 108, 109, 110], shift: 0 });
    expect(r[r.length - 2]).toMatchObject({ k: 1, dates: [97, 98, 99, 100, 101, 102, 103], shift: 7 });
    expect(r.length).toBe(8);
  });
  it('1日なら同曜日別（同じ曜日の日）、10日なら週別（7日ずつ）。データの始まりより前にかかるまとまりは出さない', () => {
    expect(trendBlocks(ds, { period: 'custom', from: 20, to: 20 }).map((b) => b.dates[0])).toEqual([6, 13, 20]);
    const r = trendBlocks(ds, { period: 'custom', from: 30, to: 39 });
    expect(r.map((b) => b.dates[0])).toEqual([5, 12, 19, 26, 33]);
    expect(r[0].dates.length).toBe(7);
    expect(trendBlocks(ds, { period: 'custom', from: 5, to: 11 }).map((b) => b.dates.length)).toEqual([7]);
  });
  it('日別は最後の日から1日ずつ14日。3日の区間で日別を選べる・週別は選べない（同曜日別に戻る）', () => {
    const d = trendBlocks(ds, { period: 'custom', from: 40, to: 42, tm: 'd' });
    expect(d.map((b) => b.dates[0])).toEqual(Array.from({ length: 14 }, (_, i) => 29 + i));
    expect(trendBlocks(ds, { period: 'custom', from: 40, to: 42, tm: 'w' }).map((b) => b.dates.length)).toEqual(Array(6).fill(3));
  });
});
