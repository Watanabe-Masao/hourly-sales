// 期間の正本（DateSelection。UI72c-02・UI73-07）：暦の指定・選んだ日・取得できた日を別々に持ち、画面は推測しない
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { sameSel, selDates, selOfSpec, selOfView, selRange, selShift, selSpan, selSub, selSubDates } from '../lib/datesel';
import { cmpSides, parseCmp } from '../lib/compare';
import { colSelOf } from '../lib/agg';
import { trendBlocks } from '../lib/period';
import { initialView } from '../state/store';
import { ROOT } from '../lib/scope';

// 1店・2025-12-01〜2026-01-31。12/31・1/1 は取り込んでいない（休み・未取込）
const recs: Rec[] = [];
for (let t = Date.UTC(2025, 11, 1); t <= Date.UTC(2026, 0, 31); t += 864e5) {
  const ymd = new Date(t).toISOString().slice(0, 10);
  if (ymd === '2025-12-31' || ymd === '2026-01-01') continue;
  recs.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 100, d: 0 }] });
}
const ds = buildDataset(recs, ['t.csv']);
const at = (y: string) => ds.dates.findIndex((x) => x.ymd === y);
const sp = (period: string, from = 0, to = 0) => selOfSpec(ds, { period, from, to });

describe('3つを別々に持つ', () => {
  it('月：暦の指定は月の全日、取得できた日は取り込んだ日だけ、欠けた日も分かる。選んだ日は無い', () => {
    const s = sp('m:2025-12');
    expect(s.span).toEqual([{ from: '2025-12-01', to: '2025-12-31' }]);
    expect(s.picked).toBeNull();
    expect(s.calendar).toHaveLength(31);
    expect(s.dates).toHaveLength(30);
    expect(s.missing).toEqual(['2025-12-31']);
  });
  it('とびとびの日：選んだ日はその日だけ。暦は広げない（UI-06）', () => {
    const s = sp(`s:${at('2025-12-01')},${at('2025-12-08')}`);
    expect(s.picked).toEqual(['2025-12-01', '2025-12-08']);
    expect(s.calendar).toEqual(['2025-12-01', '2025-12-08']);
    expect(s.dates).toEqual([at('2025-12-01'), at('2025-12-08')]);
    expect(s.span).toEqual([{ from: '2025-12-01', to: '2025-12-08' }]);
  });
  it('暦の範囲：欠けた日をまたいでも範囲のまま（欠測で範囲を変えない。INV-T01）', () => {
    const s = selRange(ds, '2025-12-30', '2026-01-02');
    expect(s.calendar).toHaveLength(4);
    expect(s.dates).toEqual([at('2025-12-30'), at('2026-01-02')]);
    expect(s.missing).toEqual(['2025-12-31', '2026-01-01']);
  });
  it('指定に戻すと同じ範囲（表へ移すとき、指定をそのまま渡す）', () => {
    for (const s of [sp('m:2026-01'), sp(`s:${at('2025-12-01')},${at('2025-12-08')}`), selRange(ds, '2025-12-30', '2026-01-02'), sp('all')]) {
      expect(sameSel(selOfView(ds, s.spec), s)).toBe(true);
    }
  });
});

describe('一部を取り出す（列の枠・グラフで絞る・曜日の行）', () => {
  it('範囲の親から続いた日を取り出すと範囲。欠けた日をまたいでも、選んだ日に縮めない', () => {
    // 以前は日の番号の並び（12/30・1/2 は番号が続いている）から推していた。いまは親の暦で決める
    const s = selSpan(ds, sp('all'), '2025-12-30', '2026-01-02');
    expect(s.picked).toBeNull();
    expect(s.spec.period).toBe('r:2025-12-30:2026-01-02');
    expect(s.missing).toHaveLength(2);
  });
  it('範囲の親でも、とびとびの日（同じ曜日の行など）は選んだ日', () => {
    const s = selSubDates(ds, sp('m:2025-12'), [at('2025-12-01'), at('2025-12-08')]);
    expect(s.picked).toEqual(['2025-12-01', '2025-12-08']);
  });
  it('選んだ日の親から取り出すと、続いていても選んだ日のまま（間の日を足さない）', () => {
    const par = sp(`s:${at('2025-12-01')},${at('2025-12-08')},${at('2025-12-15')}`);
    const s = selSpan(ds, par, '2025-12-01', '2025-12-08');
    expect(s.calendar).toEqual(['2025-12-01', '2025-12-08']);
    expect(selSub(ds, par, ['2025-12-02']).dates).toEqual([]); // 親に無い日は入らない
  });
  it('ずらす：範囲は暦のまま、選んだ日は選んだ日をずらす', () => {
    expect(selShift(ds, selRange(ds, '2026-01-05', '2026-01-11'), -7).spec.period).toBe('r:2025-12-29:2026-01-04');
    expect(selShift(ds, sp(`s:${at('2026-01-05')},${at('2026-01-07')}`), -7).calendar).toEqual(['2025-12-29', '2025-12-31'].filter((y) => at(y) >= 0));
  });
});

describe('各画面が同じ正本から読む', () => {
  it('並べる相手（前週）の暦は、基準の正本の暦をずらしたもの。選んだ日は広げない', () => {
    const cur = sp(`s:${at('2026-01-12')},${at('2026-01-14')}`);
    const s = cmpSides(ds, parseCmp('wk'), cur, -1, ROOT)!;
    expect(s.curYmds).toEqual(['2026-01-12', '2026-01-14']);
    expect(s.baseYmds).toEqual(['2026-01-05', '2026-01-07']);
  });
  it('表の推移の列の範囲（colSelOf）の取得できた日は、表の集計の推移のまとまりと同じ', () => {
    const v = { ...initialView, axis: 'trend' as const, period: 'r:2026-01-19:2026-01-25' };
    const vs = selOfView(ds, v);
    for (const b of trendBlocks(ds, v)) expect(colSelOf(ds, v, b.k, vs).dates).toEqual(b.dates);
  });
  it('日を1つずつ選んだときの決まりは1か所（datesPeriod）：続いていれば範囲、とびとびなら選んだ日', () => {
    expect(selDates(ds, [at('2025-12-01'), at('2025-12-02')]).picked).toBeNull();
    expect(selDates(ds, [at('2025-12-01'), at('2025-12-03')]).picked).toEqual(['2025-12-01', '2025-12-03']);
  });
});
