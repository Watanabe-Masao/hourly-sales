// 並べ方（日・週・月。CA04）：枠は暦で先に決める（記録が無くても消さない）。月曜はじまり、足りない枠は「一部」
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { buckets, calendarOf } from '../lib/grain';
import { cmpSides, parseCmp } from '../lib/compare';

// 2025-12-24（水）〜 2026-01-11（日）の19日。ただし 12/29〜1/4 の週は丸ごと記録なし（データに日が無い）
const recs: Rec[] = [];
for (let i = 0; i < 19; i++) {
  const t = new Date(Date.UTC(2025, 11, 24 + i)), ymd = t.toISOString().slice(0, 10);
  if (ymd >= '2025-12-29' && ymd <= '2026-01-04') continue;
  recs.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 100, d: 0 }] });
}
const ds = buildDataset(recs, ['t.csv']);
const all = ds.dates.map((_, i) => i);

describe('枠は暦で決める', () => {
  it('続いた範囲は、データに無い日も暦に入れる', () => {
    expect(calendarOf(ds, all)).toHaveLength(19);
  });
  it('週：月曜はじまり。記録の無い週も枠として残る（UI72-01）。年をまたげば年を書く（UI72-02）', () => {
    const w = buckets(ds, calendarOf(ds, all), 'w');
    expect(w.map((b) => [b.label, b.ymds.length, b.dates.length, b.partial])).toEqual([
      ['2025/12/22〜12/28', 5, 5, true], ['2025/12/29〜1/4', 7, 0, false], ['2026/1/5〜1/11', 7, 7, false],
    ]);
  });
  it('月：暦の日数に足りなければ一部。年をまたげば年を書く', () => {
    const m = buckets(ds, calendarOf(ds, all), 'm');
    expect(m.map((b) => [b.label, b.ymds.length, b.span, b.partial])).toEqual([['2025年12月', 8, 31, true], ['2026年1月', 11, 31, true]]);
  });
  it('どの並べ方でも、暦の日はちょうど1回ずつ入る', () => {
    const cal = calendarOf(ds, all);
    for (const g of ['d', 'w', 'm'] as const) expect(buckets(ds, cal, g).flatMap((b) => b.ymds).sort()).toEqual(cal);
  });
  it('とびとびの日は、その日だけ', () => {
    expect(calendarOf(ds, [0, 5])).toEqual([ds.dates[0].ymd, ds.dates[5].ymd]);
  });
});

describe('並べる2つの側の暦（UI72-01）', () => {
  it('前週：相手の暦は今の暦を7日ずらしたもの。途中の週に記録が無くても、何番目どうしはずれない', () => {
    const jan = all.filter((i) => ds.dates[i].ymd >= '2026-01-05');
    const s = cmpSides(ds, parseCmp('wk'), jan, -1, [-1, 0])!;
    expect(s.baseYmds[0]).toBe('2025-12-29');
    const bc = buckets(ds, s.curYmds, 'd'), bb = buckets(ds, s.baseYmds, 'd');
    expect(bc).toHaveLength(7);
    expect(bb).toHaveLength(7);
    expect(bb.every((b) => b.dates.length === 0)).toBe(true); // 前週は丸ごと記録なし → 枠は残り、値は「記録なし」
  });
  it('期間：相手の期間の暦で枠を作る（記録の無い週も残る）', () => {
    const s = cmpSides(ds, parseCmp('p:custom'), [0], -1, [-1, 0]);
    expect(s).not.toBeNull();
    const t = cmpSides(ds, { k: 'dates', period: 's:' + all.join(',') }, [0], -1, [-1, 0])!;
    // データにある日が続いていれば、間の記録の無い週も暦に入る（枠として残る）
    expect(buckets(ds, t.baseYmds, 'w').map((b) => b.dates.length)).toEqual([5, 0, 7]);
  });
});
