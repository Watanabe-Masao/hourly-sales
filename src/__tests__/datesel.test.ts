// 期間の正本（DateSelection。UI72c-02・UI73-07）：暦の指定・選んだ日・取得できた日を別々に持ち、画面は推測しない
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { sameSpec, sameTarget, selDates, selLabel, selOfSpec, selOfView, selPicked, selRange, selShift, normSpec, selPickSub, selSpan, selSub, selSubDates } from '../lib/datesel';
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
    expect(s.span).toEqual([]); // 選んだ日は範囲を持たない
  });
  it('暦の範囲：欠けた日をまたいでも範囲のまま（欠測で範囲を変えない。INV-T01）', () => {
    const s = selRange(ds, '2025-12-30', '2026-01-02');
    expect(s.calendar).toHaveLength(4);
    expect(s.dates).toEqual([at('2025-12-30'), at('2026-01-02')]);
    expect(s.missing).toEqual(['2025-12-31', '2026-01-01']);
  });
  it('指定に戻すと同じ範囲（表へ移すとき、指定をそのまま渡す）', () => {
    for (const s of [sp('m:2026-01'), sp(`s:${at('2025-12-01')},${at('2025-12-08')}`), selRange(ds, '2025-12-30', '2026-01-02'), sp('all')]) {
      expect(sameSpec(selOfView(ds, s.spec), s) && sameTarget(selOfView(ds, s.spec), s)).toBe(true);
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
    // T75-01 選んだ日をずらしても、データに無い日（12/31）は消えない：選んだ日は2日、取得できた日は1日、欠けは1日
    const s = selShift(ds, sp(`s:${at('2026-01-05')},${at('2026-01-07')}`), -7);
    expect(s.picked).toEqual(['2025-12-29', '2025-12-31']);
    expect(s.dates).toEqual([at('2025-12-29')]);
    expect(s.missing).toEqual(['2025-12-31']);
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
  it('T75-05 日を1つずつ選んだら、番号が続いていても選んだ日（範囲に直さない）', () => {
    expect(selDates(ds, [at('2025-12-01'), at('2025-12-02')]).picked).toEqual(['2025-12-01', '2025-12-02']);
    // 12/30 と 1/2 は番号が続いているが、暦では間に2日ある。選んだ2日のまま
    expect(selDates(ds, [at('2025-12-30'), at('2026-01-02')]).calendar).toEqual(['2025-12-30', '2026-01-02']);
  });
});

// 2年分の年末年始（2024-12-24〜2025-01-07、2025-12-24〜2026-01-07）
const recs2: Rec[] = [];
for (const [a, b] of [[Date.UTC(2024, 11, 24), Date.UTC(2025, 0, 7)], [Date.UTC(2025, 11, 24), Date.UTC(2026, 0, 7)]]) for (let t = a; t <= b; t += 864e5) {
  const ymd = new Date(t).toISOString().slice(0, 10);
  recs2.push({ store: '01', ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 100, d: 0 }] });
}
const ds2 = buildDataset(recs2, ['t.csv']);

describe('UI75 の受入（データの有無で、指定した分析の範囲を変えない）', () => {
  it('T75-02 複数年の年末年始を絞っても、期間の外の日は入らない（30日のまま。1つの長い範囲にしない）', () => {
    const ny = selOfSpec(ds2, { period: 'ny', from: 0, to: 0 });
    expect(ny.calendar).toHaveLength(30);
    const s = selSpan(ds2, ny, '2024-12-24', '2026-01-07');
    expect(s.calendar).toHaveLength(30);
    expect(s.span).toEqual([{ from: '2024-12-24', to: '2025-01-07' }, { from: '2025-12-24', to: '2026-01-07' }]);
    // UI75b-04 複数年の見出しには年を書く
    expect(selLabel(ds2, s)).toBe('2024/12/24〜2025/1/7・2025/12/24〜2026/1/7');
    expect(selSub(ds2, ny, ny.calendar).calendar).toHaveLength(30);
  });
  it('T75-03 空の日の集まりは全期間にならない', () => {
    const s = selDates(ds, []);
    expect(s.spec.period).not.toBe('all');
    expect(s.calendar).toEqual([]);
    expect(selOfView(ds, s.spec).dates).toEqual([]);
  });
  it('T75-04 期間のはじめ・おわりが欠けても、推移の間隔は指定の暦で決まる（14日の範囲は週別：暦の最後の日から7日ずつ）', () => {
    // 12/29〜1/11（14日）。12/31・1/1 は欠け。はじめ・おわりの日が欠けたときも同じ
    const v = { period: 'r:2025-12-29:2026-01-11', from: 0, to: 0 };
    const b = trendBlocks(ds, v);
    expect(b.find((x) => x.k === 1)!.shift).toBe(7);
    expect(b.find((x) => x.k === 0)).toMatchObject({ from: '2026-01-05', to: '2026-01-11' });
    const ds3 = buildDataset(recs.filter((r) => !['2026-01-10', '2026-01-11', '2025-12-29'].includes(r.ymd)), ['t.csv']);
    expect(trendBlocks(ds3, v).find((x) => x.k === 1)!.shift).toBe(7);
  });
  it('T75-06 全日が未取込でも、指定した期間と相手の暦は残る', () => {
    const s = selRange(ds, '2025-12-31', '2026-01-01');
    expect(s.calendar).toEqual(['2025-12-31', '2026-01-01']);
    expect(s.dates).toEqual([]);
    const c = cmpSides(ds, parseCmp('wk'), s, -1, ROOT)!;
    expect(c.baseYmds).toEqual(['2025-12-24', '2025-12-25']);
    expect(c.cur).toEqual([]);
  });
  it('T75-08 データを足す前後で、選んだ日（暦の日）は変わらない', () => {
    const spec = selDates(ds, [at('2025-12-30'), at('2026-01-02')]).spec;
    const more = buildDataset([...recs, { ...recs[0], ymd: '2025-12-31', label: '12-31' }], ['t.csv']);
    expect(selOfView(more, spec).calendar).toEqual(['2025-12-30', '2026-01-02']);
  });
  it('T75-09 見出しは指定した暦から（取得できた日の端から作らない）', () => {
    expect(selLabel(ds, selRange(ds, '2025-12-31', '2026-01-02'))).toBe('12/31(水)〜1/2(金)');
    expect(selLabel(ds, selPicked(ds, ['2025-12-29', '2025-12-31']))).toMatch(/12\/29.*12\/31.*2日/);
  });
  it('T75-10 相対の比較のそろえたい日数は、指定した暦の日数', () => {
    const c = cmpSides(ds, parseCmp('wk'), selRange(ds, '2025-12-29', '2026-01-04'), -1, ROOT)!;
    expect(c.pairs!.want).toBe(7);
    expect(c.pairs!.n).toBe(5);
  });
});

describe('UI75b の受入', () => {
  it('UI75b-05 取得できた日が無いまとまりも推移の枠に残る', () => {
    // 12/29〜1/4 の週の1つ前（12/22〜12/28）は取り込んである。2つ前も。1/1 を含む週だけ欠けがある
    const ds4 = buildDataset(recs.filter((r) => !(r.ymd >= '2025-12-22' && r.ymd <= '2025-12-28')), ['t.csv']);
    const b = trendBlocks(ds4, { period: 'r:2026-01-05:2026-01-11', from: 0, to: 0 });
    const k2 = b.find((x) => x.k === 2)!;
    expect(k2.dates).toEqual([]);
    expect(b.find((x) => x.k === 3)!.dates).toHaveLength(7);
  });
  it('UI75b-03 曜日の行は、その曜日の対象の日（データに無い日も入る）。集計の分母とは別', () => {
    const par = sp('m:2025-12');
    const wed = par.calendar.filter((y) => new Date(y + 'T00:00:00Z').getUTCDay() === 3); // 12/31 は未取込
    const s = selPickSub(ds, par, wed);
    expect(s.calendar).toHaveLength(5);
    expect(s.dates).toHaveLength(4);
    expect(s.missing).toEqual(['2025-12-31']);
  });
  it('UI75b-06 暦として読めない指定は error、データが無いだけの指定は正しい', () => {
    expect(normSpec(ds, { period: 'r:2025-02-30:2025-03-01', from: 0, to: 0 })).toHaveProperty('error');
    expect(normSpec(ds, { period: 'm:2025-13', from: 0, to: 0 })).toHaveProperty('error');
    expect(normSpec(ds, { period: 'x:1', from: 0, to: 0 })).toHaveProperty('error');
    expect(normSpec(ds, { period: 'm:2030-04', from: 0, to: 0 })).toEqual({ spec: { period: 'm:2030-04', from: 0, to: 0 } });
    // 重なる範囲・逆向きの範囲は、そろえた書き方に
    expect(normSpec(ds, { period: 'r:2025-12-05:2025-12-01;2025-12-03:2025-12-08', from: 0, to: 0 })).toEqual({ spec: { period: 'r:2025-12-01:2025-12-08', from: 0, to: 0 } });
  });
});
