// 分析の条件の不変条件（UIレビュー UI-01・06・07）：変えたものだけが変わる
import { selDates } from '../lib/datesel';
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { changedKeys, followFrame, frameDiff, frameHours, type Frame } from '../lib/context';
import { periodDates, periodLabel, trendBlocks } from '../lib/period';
import { sanitizeView } from '../lib/remap';
import { initialView } from '../state/store';
import type { Scope } from '../lib/scope';

// 2店 × 12/1〜12/28（28日）、9〜20時
const recs: Rec[] = [];
for (const store of ['01', '02']) for (let d = 1; d <= 28; d++) {
  const ymd = `2025-12-${String(d).padStart(2, '0')}`;
  recs.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'],
    hours: [9, 20].map((h) => ({ h, q: 1, a: 100, d: 0 })) });
}
const ds = buildDataset(recs, ['t.csv']);
const fr = (p: Partial<Frame>): Frame => ({ store: -1, period: 'all', from: 0, to: 0, h1: null, h2: null, ...p });
// グラフで絞った状態：05店ではなく 01店（番号 1）・12/5・15〜18時・みかん
const focused: Scope = { node: [3, 0], store: 1, sel: selDates(ds, [4]), hours: [15, 16, 17, 18] };

describe('表の指定を変えたとき、開いている画面は変わった範囲だけ合わせる', () => {
  it('日付だけ変える → 日付だけ。店・時間帯・項目はグラフで絞ったまま（UI-07）', () => {
    const r = followFrame(ds, fr({}), fr({ period: 'd:7' }), focused);
    expect({ ...r, sel: r.sel.dates }).toEqual({ node: [3, 0], store: 1, sel: [7], hours: [15, 16, 17, 18] });
    expect(r.sel.spec.period).toBe('d:7'); // 範囲は、表の指定（正本）をそのまま持つ
  });
  it('店だけ変える → 店だけ', () => {
    const r = followFrame(ds, fr({}), fr({ store: 0 }), focused);
    expect(r).toEqual({ ...focused, store: 0 });
  });
  it('時間帯だけ変える → 時間帯だけ', () => {
    const r = followFrame(ds, fr({}), fr({ h1: 10, h2: 12 }), focused);
    expect(r).toEqual({ ...focused, hours: [10, 11, 12] });
  });
  it('同じ日になる指定の書きかえ（全期間 → 全部の日を範囲で）は、変わっていないとみなす', () => {
    expect(frameDiff(ds, fr({}), fr({ period: 'custom', from: 0, to: 27 }))).toEqual({ store: false, dates: false, hours: false });
    expect(followFrame(ds, fr({}), fr({ period: 'custom', from: 0, to: 27 }), focused)).toEqual(focused);
  });
});

describe('とびとびの日は、とびとびのまま（UI-06）', () => {
  it('12/1 と 12/8 → 2日のまま（12/1〜12/8 の8日にしない）。選んだ日は暦の日で持つ', () => {
    const p = selDates(ds, [7, 0]);
    expect(p.spec.period).toBe('y:2025-12-01,2025-12-08');
    expect(periodDates(ds, p.spec.period)).toEqual([0, 7]);
  });
  it('選んだ日は、番号が続いていても・全部でも選んだ日のまま。0日は0日（UI75-03・05）', () => {
    expect(selDates(ds, [3, 4, 5]).picked).toHaveLength(3);
    expect(selDates(ds, ds.dates.map((_, i) => i)).kind).toBe('dates');
    expect(selDates(ds, []).dates).toEqual([]);
    expect(selDates(ds, []).kind).toBe('dates');
  });
  it('名前：同じ曜日なら「〜の月曜2日」', () => {
    expect(periodLabel(ds, 's:0,7')).toMatch(/月曜2日/);
  });
  it('推移でさかのぼるのも、同じ並びのとびとびの日', () => {
    const b = trendBlocks(ds, { period: 's:14,21', from: 0, to: 0 });
    expect(b.find((x) => x.k === 0)!.dates).toEqual([14, 21]);
    expect(b.find((x) => x.k === 1)!.dates).toEqual([0, 7]);
  });
  it('日の番号が今のデータに結びつけられなければ、外して知らせる。結びつけば暦の日に直す', () => {
    const notes: string[] = [];
    expect(sanitizeView(ds, { ...initialView, period: 's:0,99' }, notes).period).toBe('all');
    expect(notes[0]).toMatch(/結びつけられません/);
    expect(sanitizeView(ds, { ...initialView, period: 's:0,7' }).period).toBe('y:2025-12-01,2025-12-08');
  });
  it('UI75b-01 データが無いだけの指定は、起動しても残す（月・範囲・並べる期間）。暦として読めない指定だけ外す', () => {
    const notes: string[] = [];
    expect(sanitizeView(ds, { ...initialView, period: 'm:2030-04', cmp: 'p:r:2030-01-01:2030-01-07' }, notes)).toEqual({});
    expect(notes).toEqual([]);
    expect(sanitizeView(ds, { ...initialView, period: 'r:2025-13-01:2025-12-05' }, notes).period).toBe('all');
    expect(sanitizeView(ds, { ...initialView, cmp: 'p:y:2025-02-30' }, notes).cmp).toBe('off');
    expect(notes).toHaveLength(2);
  });
});

describe('≡ の指定は、変えた値だけを書く', () => {
  it('同じ値は書かない（グラフで絞った店・時間帯が、表の指定に揃って消えないように）', () => {
    expect(changedKeys({ store: 1, period: 'all', h1: 15, h2: 18 }, { store: 1, period: 'd:3', h1: 15, h2: 18 })).toEqual({ period: 'd:3' });
    expect(changedKeys({ sel: [[], [], [], [1]] }, { sel: [[], [], [], [1]] })).toEqual({});
  });
  it('時間帯の指定から時台の並び', () => {
    expect(frameHours(ds, { h1: 9, h2: 11 })).toEqual([9, 10, 11]);
    expect(frameHours(ds, { h1: null, h2: null })).toEqual(ds.hours);
  });
});
