// 並べ方（日・週・月。CA04）：枠は暦で先に決める（記録が無くても消さない）。月曜はじまり、足りない枠は「一部」
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { autoGrain, buckets } from '../lib/grain';
import { selDates, selOfSpec, selRange } from '../lib/datesel';
import { calendarOfPeriod } from '../lib/period';
// 取り込んだ最初の日〜最後の日の暦の範囲（範囲の指定）。とびとびの日は選んだ日（selDates）
const rangeCal = (ds: Parameters<typeof selDates>[0]) => selRange(ds, ds.dates[0].ymd, ds.dates[ds.dates.length - 1].ymd).calendar;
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
    expect(rangeCal(ds)).toHaveLength(19);
  });
  it('週：月曜はじまり。記録の無い週も枠として残る（UI72-01）。年をまたげば年を書く（UI72-02）', () => {
    const w = buckets(ds, rangeCal(ds), 'w');
    expect(w.map((b) => [b.label, b.ymds.length, b.dates.length, b.partial])).toEqual([
      ['2025/12/22〜12/28', 5, 5, true], ['2025/12/29〜1/4', 7, 0, false], ['2026/1/5〜1/11', 7, 7, false],
    ]);
  });
  it('月：暦の日数に足りなければ一部。年をまたげば年を書く', () => {
    const m = buckets(ds, rangeCal(ds), 'm');
    expect(m.map((b) => [b.label, b.ymds.length, b.span, b.partial])).toEqual([['2025年12月', 8, 31, true], ['2026年1月', 11, 31, true]]);
  });
  it('どの並べ方でも、暦の日はちょうど1回ずつ入る', () => {
    const cal = rangeCal(ds);
    for (const g of ['d', 'w', 'm'] as const) expect(buckets(ds, cal, g).flatMap((b) => b.ymds).sort()).toEqual(cal);
  });
  it('とびとびの日は、その日だけ', () => {
    expect(selDates(ds, [0, 5]).calendar).toEqual([ds.dates[0].ymd, ds.dates[5].ymd]);
  });
});

describe('並べる2つの側の暦（UI72-01）', () => {
  it('前週：相手の暦は今の暦を7日ずらしたもの。途中の週に記録が無くても、何番目どうしはずれない', () => {
    const jan = all.filter((i) => ds.dates[i].ymd >= '2026-01-05');
    const s = cmpSides(ds, parseCmp('wk'), selDates(ds, jan), -1, [-1, 0])!;
    expect(s.baseYmds[0]).toBe('2025-12-29');
    const bc = buckets(ds, s.curYmds, 'd'), bb = buckets(ds, s.baseYmds, 'd');
    expect(bc).toHaveLength(7);
    expect(bb).toHaveLength(7);
    expect(bb.every((b) => b.dates.length === 0)).toBe(true); // 前週は丸ごと記録なし → 枠は残り、値は「記録なし」
  });
  it('期間：相手の期間の暦で枠を作る（記録の無い週も残る）', () => {
    const s = cmpSides(ds, parseCmp('p:custom'), selDates(ds, [0]), -1, [-1, 0]);
    expect(s).not.toBeNull();
    // 範囲（r:）は暦のすべての日。間の記録の無い週も枠として残る
    const t = cmpSides(ds, { k: 'dates', period: 'r:2025-12-24:2026-01-11' }, selDates(ds, [0]), -1, [-1, 0])!;
    expect(buckets(ds, t.baseYmds, 'w').map((b) => b.dates.length)).toEqual([5, 0, 7]);
    // 選んだ日（s:）は、その日だけ（広げない。INV-T04）
    const u = cmpSides(ds, { k: 'dates', period: 's:' + all.join(',') }, selDates(ds, [0]), -1, [-1, 0])!;
    expect(buckets(ds, u.baseYmds, 'w').map((b) => b.dates.length)).toEqual([5, 7]);
  });
});

// ---------------------------------------------------------------- UI72b（第2回の審査）と時系列の不変条件
import { shiftBucket } from '../lib/grain';

// 2025-11-24（月）〜 2026-03-31。ただし 2025-12-01〜12-03 は全店で記録なし。2月・3月もあり
const recs2: Rec[] = [];
for (let t = Date.UTC(2025, 10, 24); t <= Date.UTC(2026, 2, 31); t += 864e5) {
  const ymd = new Date(t).toISOString().slice(0, 10);
  if (ymd >= '2025-12-01' && ymd <= '2025-12-03') continue;
  recs2.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: +ymd.slice(8, 10), d: 0 }] });
}
const ds2 = buildDataset(recs2, ['t2.csv']);
const at = (y: string) => ds2.dates.findIndex((x) => x.ymd === y);

describe('UI72b・INV-T01〜06', () => {
  it('T72b-01 前日を週で見る：相手の枠は基準の週を1日ずらした7日（12/6〜12/12）。1日＋6日に分けない', () => {
    const s = cmpSides(ds2, parseCmp('day'), selOfSpec(ds2, { period: 'r:2025-12-08:2025-12-14', from: 0, to: 0 }), -1, [-1, 0])!;
    expect(s.shift).toBe(1);
    const bc = buckets(ds2, s.curYmds, 'w'), bb = bc.map((b) => shiftBucket(ds2, b, s.shift!));
    expect(bb).toHaveLength(1);
    expect([bb[0].ymds[0], bb[0].ymds[6], bb[0].ymds.length]).toEqual(['2025-12-07', '2025-12-13', 7]);
  });
  it('T72b-02 前週を月で見る：1月の枠をそのまま7日ずらす（12/25〜1/24 が1つの枠。月の切れ目で分けない）', () => {
    const s = cmpSides(ds2, parseCmp('wk'), selOfSpec(ds2, { period: 'm:2026-01', from: 0, to: 0 }), -1, [-1, 0])!;
    const bb = buckets(ds2, s.curYmds, 'm').map((b) => shiftBucket(ds2, b, s.shift!));
    expect(bb).toHaveLength(1);
    expect([bb[0].ymds[0], bb[0].ymds[30]]).toEqual(['2025-12-25', '2026-01-24']);
  });
  it('T72b-03・INV-T01 月初が全店で未取込でも、12月の暦は 12/1 から（欠測で範囲を変えない）', () => {
    const cal = calendarOfPeriod(ds2, 'm:2025-12');
    expect([cal[0], cal.length]).toEqual(['2025-12-01', 31]);
    const w = buckets(ds2, cal, 'w');
    expect(w[0]).toMatchObject({ label: '12/1〜12/7', partial: false });
    expect(w[0].dates).toHaveLength(4); // 12/1〜12/3 は記録なし
  });
  it('T72b-04・INV-T04 範囲と選んだ日は、日の番号ではなく指定で区別する', () => {
    expect(calendarOfPeriod(ds2, 'r:2025-12-01:2025-12-08')).toHaveLength(8);
    expect(calendarOfPeriod(ds2, `s:${at('2025-12-04')},${at('2025-12-08')}`)).toEqual(['2025-12-04', '2025-12-08']);
  });
  it('T72b-05 2月と3月：枠の暦の日数はそれぞれ（28日・31日）', () => {
    expect(buckets(ds2, calendarOfPeriod(ds2, 'm:2026-02'), 'm')[0].span).toBe(28);
    expect(buckets(ds2, calendarOfPeriod(ds2, 'm:2026-03'), 'm')[0].span).toBe(31);
  });
  it('T72b-07・INV-T03 日・週・月のどれでも、実績の合計は同じ', () => {
    const val = (i: number) => +ds2.dates[i].ymd.slice(8, 10);
    const cal = calendarOfPeriod(ds2, 'all');
    const tot = (g: 'd' | 'w' | 'm') => buckets(ds2, cal, g).reduce((t, b) => t + b.dates.reduce((u, i) => u + val(i), 0), 0);
    expect(tot('w')).toBe(tot('d'));
    expect(tot('m')).toBe(tot('d'));
  });
  it('INV-T02 粒度を変えても、相対の相手の日の対応は変わらない（どの粒度でも、相手の日＝基準の日−ずらす日数）', () => {
    const s = cmpSides(ds2, parseCmp('wk'), selOfSpec(ds2, { period: 'r:2026-01-05:2026-02-15', from: 0, to: 0 }), -1, [-1, 0])!;
    for (const g of ['d', 'w', 'm'] as const) {
      const pairs = buckets(ds2, s.curYmds, g).flatMap((b) => { const sb = shiftBucket(ds2, b, s.shift!); return b.ymds.map((y, i) => [y, sb.ymds[i]]); });
      expect(pairs.every(([a, b]) => (Date.parse(a) - Date.parse(b)) / 864e5 === 7)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------- UI72c-01：複数年の年末年始
import { periodDates, trendBlocks } from '../lib/period';

describe('UI72c-01 年末年始を3年分取り込んだとき', () => {
  // 2023-12-20〜2026-01-10 の毎日。金額は年末年始の年ごとに 100・120・150（年の区別が合計でわかるように）
  const recs3: Rec[] = [];
  for (let t = Date.UTC(2023, 11, 20); t <= Date.UTC(2026, 0, 10); t += 864e5) {
    const ymd = new Date(t).toISOString().slice(0, 10), m = ymd.slice(5, 7), y = +ymd.slice(0, 4);
    const season = m === '12' ? y : y - 1;
    const a = season === 2023 ? 100 : season === 2024 ? 120 : 150;
    recs3.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a, d: 0 }] });
  }
  const ds3 = buildDataset(recs3, ['t3.csv']);
  const amt = (i: number) => recs3.find((r) => r.ymd === ds3.dates[i].ymd)!.hours[0].a;

  it('暦は3年分の年末年始（15日×3）。集計対象（periodDates）と同じ日の集まり', () => {
    const cal = calendarOfPeriod(ds3, 'ny');
    expect(cal).toHaveLength(45);
    expect([cal[0], cal[14], cal[15], cal[44]]).toEqual(['2023-12-24', '2024-01-07', '2024-12-24', '2026-01-07']);
    expect(periodDates(ds3, 'ny').map((i) => ds3.dates[i].ymd)).toEqual(cal);
  });
  it('INV-T03 日・週・月のどれでも、暦の枠に入る合計は集計対象の合計と同じ（15×(100+120+150)）', () => {
    const want = periodDates(ds3, 'ny').reduce((t, i) => t + amt(i), 0);
    expect(want).toBe(15 * 370);
    for (const g of ['d', 'w', 'm'] as const) expect(buckets(ds3, calendarOfPeriod(ds3, 'ny'), g).reduce((t, b) => t + b.dates.reduce((u, i) => u + amt(i), 0), 0)).toBe(want);
  });
  it('月の枠は年ごと（2023年12月・2024年1月・…）で、12月と1月を年をまたいでまとめない', () => {
    expect(buckets(ds3, calendarOfPeriod(ds3, 'ny'), 'm').map((b) => [b.label, b.ymds.length])).toEqual([
      ['2023年12月', 8], ['2024年1月', 7], ['2024年12月', 8], ['2025年1月', 7], ['2025年12月', 8], ['2026年1月', 7],
    ]);
  });
  it('推移のさかのぼりも、年末年始の日だけ（間の日を足さない）', () => {
    const b = trendBlocks(ds3, { period: 'ny', from: 0, to: 0 });
    expect(b.find((x) => x.k === 0)!.dates).toHaveLength(45);
  });
});

describe('並べ方は期間の長さで決める（ボタンで選ばせない）', () => {
  const days = (a: string, n: number) => Array.from({ length: n }, (_, i) => { const t = new Date(a + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + i); return t.toISOString().slice(0, 10); });
  it('1日だけなら日（週・月にしても枠が1つ）', () => expect(autoGrain(ds, ['2025-12-24'])).toBe('d'));
  it('31日までは日', () => expect(autoGrain(ds, days('2025-12-01', 31))).toBe('d'));
  it('32日〜週の枠16まで週', () => expect(autoGrain(ds, days('2025-12-01', 38))).toBe('w'));
  it('それより長ければ月', () => expect(autoGrain(ds, days('2025-01-01', 200))).toBe('m'));
});
