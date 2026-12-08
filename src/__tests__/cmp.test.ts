// 共通の「並べる」（CA01〜CA09）：どの相手でも、基準と相手の店×日の組に直して同じ集計で数える
import { selDates } from '../lib/datesel';
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { cmpKey, cmpSides, parseCmp, SD, sideConds, storeMix } from '../lib/compare';
import { signedAt } from '../ui/panel/GraphB';
import { diffRate } from '../lib/metrics';

// 2店 × 12/1〜12/14。02店は 12/3 に記録なし
const recs: Rec[] = [];
for (const store of ['01', '02']) for (let d = 1; d <= 14; d++) {
  if (store === '02' && d === 3) continue;
  const ymd = `2025-12-${String(d).padStart(2, '0')}`;
  recs.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 100, d: 0 }] });
}
const ds = buildDataset(recs, ['t.csv']);
const ROOT: [number, number] = [-1, 0];

describe('保存形', () => {
  it('行き来しても同じ', () => {
    for (const s of ['off', 'day', 'wk', 'prev', 'p:m:2025-12', 'p:s:0,7', 'st:1', 'n:3:0']) expect(cmpKey(parseCmp(s))).toBe(s);
  });
});

describe('並べる2つの側', () => {
  it('前週：同じ店で両方の日に記録がある組だけ（12/10 の前週 12/3 は 02店に記録がない）', () => {
    const s = cmpSides(ds, parseCmp('wk'), selDates(ds, [9]), -1, ROOT)!;
    expect(s.cur).toEqual([0 * SD + 9]);
    expect(s.base).toEqual([0 * SD + 2]);
    expect(s.pairs).toEqual({ n: 1, want: 1, full: false, have: 2 });
  });
  it('選んだ期間：長さが違ってもそのまま。記録のある店×日すべて', () => {
    const s = cmpSides(ds, parseCmp('p:s:0,1,2'), selDates(ds, [7, 8]), -1, ROOT)!;
    expect(s.cur.length).toBe(4);
    expect(s.base.length).toBe(5); // 02店の 12/3 は無い
    expect([s.curDays, s.baseDays]).toEqual([2, 3]);
    expect(s.pairs).toBeNull();
  });
  it('店：両方の店に記録がある日だけ', () => {
    const s = cmpSides(ds, parseCmp('st:1'), selDates(ds, [1, 2, 3]), 0, ROOT)!;
    expect(s.cur).toEqual([1, 3]);
    expect(s.base).toEqual([SD + 1, SD + 3]);
    expect(s.pairs).toEqual({ n: 2, want: 3, full: false });
  });
  it('項目：同じ店×日で、項目だけを替える', () => {
    const s = cmpSides(ds, parseCmp('n:2:0'), selDates(ds, [0]), -1, [3, 0])!;
    expect(s.cur).toEqual(s.base);
    expect(s.baseNode).toEqual([2, 0]);
    expect(s.curNode).toEqual([3, 0]);
  });
  it('並べないときは null', () => {
    expect(cmpSides(ds, parseCmp('off'), selDates(ds, [0]), -1, ROOT)).toBeNull();
  });
});

describe('UI71：尺度・内訳・記録なし', () => {
  it('UI71-01 長さの違う期間は1日平均にそろえる印（perDay）。同じ長さなら合計のまま', () => {
    expect(cmpSides(ds, parseCmp('p:s:0,1,2'), selDates(ds, [7, 8]), -1, ROOT)!.perDay).toBe(true);
    expect(cmpSides(ds, parseCmp('p:s:0,1'), selDates(ds, [7, 8]), -1, ROOT)!.perDay).toBe(false);
    expect(cmpSides(ds, parseCmp('wk'), selDates(ds, [9]), -1, ROOT)!.perDay).toBe(false);
  });
  it('UI71-02 今の側に記録が無ければ、今の組は空（0 として並べない）', () => {
    const s = cmpSides(ds, parseCmp('st:0'), selDates(ds, [2]), 1, ROOT)!; // 02店は 12/3 に記録なし
    expect(s.cur).toEqual([]);
    expect(s.base).toEqual([]);
    const t = cmpSides(ds, parseCmp('p:d:0'), selDates(ds, [2]), 1, ROOT, 'all')!;
    expect(t.cur).toEqual([]);
    expect(t.base).toEqual([SD + 0]);
  });
  it('UI71-05 全店と個店・部門とその中は「内訳」と分かる', () => {
    expect(cmpSides(ds, parseCmp('st:1'), selDates(ds, [0]), -1, ROOT)!.part).toBe('base-in-cur');
    expect(cmpSides(ds, parseCmp('st:1'), selDates(ds, [0]), 0, ROOT)!.part).toBeNull();
    expect(cmpSides(ds, parseCmp('n:3:0'), selDates(ds, [0]), -1, [0, 0])!.part).toBe('base-in-cur');
    expect(cmpSides(ds, parseCmp('n:0:0'), selDates(ds, [0]), -1, [3, 0])!.part).toBe('cur-in-base');
  });
});

describe('UI71b', () => {
  it('T71b-01 マイナスは 0 の線より下に描く（位置の決まりは1つ）', () => {
    expect(signedAt(-50, 100, -50)).toEqual({ height: `${(50 / 150) * 100}%`, bottom: '0%' });
    expect(signedAt(100, 100, -50).bottom).toBe(`${(50 / 150) * 100}%`);
  });
  it('T71b-03 項目を並べるとき、絞り込みは基準だけ。除外は両方', () => {
    const cond = { ex: ['3:5'], sel: [[], [], [], [7]] };
    const r = sideConds(parseCmp('n:3:8'), cond);
    expect(r.cur).toBe(cond);
    expect(r.base).toEqual({ ex: ['3:5'], sel: [[], [], [], []] });
    expect(sideConds(parseCmp('wk'), cond).base).toBe(cond);
  });
  it('T71b-04 記録のある店の顔ぶれが違えば分かる', () => {
    const s = cmpSides(ds, parseCmp('p:d:2'), selDates(ds, [3]), -1, ROOT, 'all')!; // 12/3 は 02店に記録なし（記録すべてで数えたとき）
    expect(storeMix(s)).toMatchObject({ cur: 2, base: 1, same: false, sameDays: false });
    expect(storeMix(cmpSides(ds, parseCmp('p:d:4'), selDates(ds, [3]), -1, ROOT, 'all')!).same).toBe(true);
  });
  it('UI71c-04 店はそろっていても、店ごとの記録のある日の割合が違えば分かる', () => {
    const s = cmpSides(ds, parseCmp('p:s:1,2'), selDates(ds, [4, 5]), -1, ROOT)!; // 相手：02店は 12/3 が無い（2日のうち1日）
    const m = storeMix(s);
    expect([m.same, m.sameDays, m.uneven]).toEqual([true, false, ['1']]);
    expect(storeMix(cmpSides(ds, parseCmp('p:s:4,5'), selDates(ds, [6, 7]), -1, ROOT)!).sameDays).toBe(true);
  });
});

describe('増減率', () => {
  it('相手が 0 なら出さない（差は出せる）。0 と 0 は値なし', () => {
    expect(diffRate(120, 100).v).toBeCloseTo(0.2);
    expect(diffRate(100, 0).why).toBe('zero-den');
    expect(diffRate(0, 0).why).toBe('empty');
    expect(diffRate(100, -5).why).toBe('negative');
  });
});
