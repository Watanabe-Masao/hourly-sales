// データの取得状況：記録あり・記録なし・未取込を見分ける／追加の取り込みは期間ごとに差し替える／推移の欠けの判定
import { describe, expect, it } from 'vitest';
import { appendWithAudit, buildDataset, coverOf, type Dataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { coversOf, dayState, dayStates, type Cover } from '../lib/coverage';
import { shapeTrend, weekBlocks } from '../lib/trend';

const rec = (store: string, ymd: string, item: string, a: number): Rec => ({
  store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: [item, '商品' + item], hours: [{ h: 10, q: 1, a, d: 0 }],
});
const cv = (store: string, from: string, to: string, file = 'f.csv'): Cover => ({ store, from, to, file, h0: 9, h1: 20 });
const day = (ds: Dataset, ymd: string) => ds.dates.findIndex((d) => d.ymd === ymd);

describe('店×日の状態', () => {
  // 店01：12/1〜12/3 のファイル。12/2 は明細なし。店02：12/1〜12/1 のファイルだけ
  const ds = buildDataset([rec('01', '2025-12-01', '1', 100), rec('01', '2025-12-03', '1', 100), rec('02', '2025-12-01', '1', 50)], ['a', 'b'],
    [cv('01', '2025-12-01', '2025-12-03'), cv('02', '2025-12-01', '2025-12-01')]);
  it('記録あり・記録なし（取り込んだ期間の中で明細が無い）・未取込（その期間を取り込んでいない）', () => {
    // 12/2 は、どの店にも明細が無いので日の並びに無い。12/3 で見る
    const s01 = ds.stores.indexOf('01'), s02 = ds.stores.indexOf('02');
    expect(dayState(ds, s01, day(ds, '2025-12-03'))).toBe('rec');
    expect(dayState(ds, s02, day(ds, '2025-12-03'))).toBe('out');
    expect(dayState(ds, -1, day(ds, '2025-12-03'))).toBe('rec');
  });
  it('取り込んだ期間の中で明細が無い日は「記録なし」（休業かどうかは分からない）', () => {
    const d2 = buildDataset([rec('01', '2025-12-01', '1', 100), rec('02', '2025-12-02', '1', 50), rec('01', '2025-12-03', '1', 100)], ['a', 'b'],
      [cv('01', '2025-12-01', '2025-12-03'), cv('02', '2025-12-02', '2025-12-02')]);
    const s01 = d2.stores.indexOf('01'), s02 = d2.stores.indexOf('02');
    expect(dayState(d2, s01, day(d2, '2025-12-02'))).toBe('none');
    expect(dayState(d2, s02, day(d2, '2025-12-01'))).toBe('out');
    expect(dayState(d2, -1, day(d2, '2025-12-02'))).toBe('rec');
  });
  it('前の版で保存したデータ（取得範囲が無い）は、店ごとに明細の最初の日〜最後の日とみなす', () => {
    const old = { ...ds, cover: undefined };
    expect(coversOf(old).map((c) => [c.store, c.from, c.to, c.guess])).toEqual([['01', '2025-12-01', '2025-12-03', true], ['02', '2025-12-01', '2025-12-01', true]]);
    expect(dayStates(old).covered.size).toBe(2 + 1); // 日の並びにあるのは 12/1・12/3（12/2 はどの店にも明細が無い）
  });
});

describe('追加の取り込み：期間ごとに差し替える', () => {
  const prev = buildDataset([rec('01', '2025-12-01', '1', 100), rec('01', '2025-12-01', '2', 30), rec('01', '2025-12-02', '1', 200), rec('02', '2025-12-01', '1', 70)], ['old.csv'],
    [cv('01', '2025-12-01', '2025-12-02', 'old.csv'), cv('02', '2025-12-01', '2025-12-01', 'old2.csv')]);
  const tot = (ds: Dataset) => ds.facts.a.reduce((a, x) => a + x, 0);
  it('訂正した CSV で消えた商品は、前のデータから残らない', () => {
    // 店01 の 12/1〜12/2 を出し直したら、商品2 は無かった（前は商品ごとの上書きだったので、商品2 の 30円が残っていた）
    const r = appendWithAudit(prev, [rec('01', '2025-12-01', '1', 110), rec('01', '2025-12-02', '1', 200)], ['new.csv'], [cv('01', '2025-12-01', '2025-12-02', 'new.csv')]);
    expect(tot(r.ds)).toBe(110 + 200 + 70);
    expect(r.ds.levels[3].map((x) => x[2])).not.toContain('2');
    expect(r.audit).toEqual({ replacedDays: 2, before: 330, after: 310, addedDays: 0 });
  });
  it('同じファイルを2回取り込んでも、合計は変わらない', () => {
    const recs = [rec('01', '2025-12-01', '1', 100), rec('01', '2025-12-01', '2', 30), rec('01', '2025-12-02', '1', 200)];
    const r = appendWithAudit(prev, recs, ['same.csv'], [cv('01', '2025-12-01', '2025-12-02', 'same.csv')]);
    expect(tot(r.ds)).toBe(tot(prev));
    expect(r.audit.before).toBe(r.audit.after);
  });
  it('新しいファイルの期間の外と、ほかの店は、そのまま残す。新しい日は足す', () => {
    const r = appendWithAudit(prev, [rec('01', '2025-12-03', '1', 500)], ['dec3.csv'], [cv('01', '2025-12-03', '2025-12-03', 'dec3.csv')]);
    expect(tot(r.ds)).toBe(tot(prev) + 500);
    expect(r.audit).toEqual({ replacedDays: 0, before: 0, after: 0, addedDays: 1 });
    expect(r.ds.cover!.length).toBe(3);
  });
});

describe('推移：あるはずの店×日で、欠けを数える', () => {
  const ds = { dates: Array.from({ length: 14 }, (_, i) => ({ ymd: `2025-12-${String(i + 1).padStart(2, '0')}` })) };
  const w = weekBlocks(ds.dates, 13);
  it('毎週同じ曜日の記録が無いと、前は欠けに気づけなかった。取り込んだ期間を渡せば、欠けとして数える', () => {
    // 月曜（12/1・12/8）の記録が両方の週に無い
    const days = w.flatMap((x) => x.dates).filter((d) => d !== 0 && d !== 7);
    const have = days.map((d) => ({ x: d, s: 0 })), rows = days.map((d) => ({ k: 1, x: d, s: 0, q: 1, a: 100 }));
    expect(shapeTrend(rows, have, w, ds.dates, 1).ok).toEqual([true, true]); // 前の判定
    const t = shapeTrend(rows, have, w, ds.dates, 1, w.flatMap((x) => x.dates).map((d) => ({ x: d, s: 0 })));
    expect(t.ok).toEqual([false, false]);
    expect([t.have, t.exp]).toEqual([[6, 6], [7, 7]]);
  });
});

describe('ファイルの取得範囲', () => {
  it('ファイル名が 店_年月.csv なら、始まりはその月の1日（月の初めに明細の無い日は「記録なし」）。終わりは最後の明細の日', () => {
    const rs = [rec('03', '2026-01-03', '1', 1), rec('03', '2026-01-20', '1', 1)];
    expect(coverOf(rs, '03', 'top/03/03_2601.csv', [9, 20])).toMatchObject({ from: '2026-01-01', to: '2026-01-20' });
    expect(coverOf(rs, '03', 'top/03/03_2512.csv', [9, 20])).toMatchObject({ from: '2026-01-03', to: '2026-01-20' }); // 名前の月と合わなければ、明細の範囲
    expect(coverOf(rs, '03', 'sales.csv', [9, 20])).toMatchObject({ from: '2026-01-03', to: '2026-01-20' });
    expect(coverOf([], '03', 'a.csv', [9])).toBeNull();
  });
});
