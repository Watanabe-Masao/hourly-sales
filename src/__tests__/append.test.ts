import { describe, it, expect } from 'vitest';
import { buildDataset, datasetToRecs, appendDataset } from '../data/importer';
import type { Rec } from '../data/csv';

const rec = (store: string, ymd: string, item: string, a: number): Rec => ({
  store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['601', '柑橘'], cls: ['6010', 'みかん'], item: [item, '温州' + item],
  hours: [{ h: 9, q: 1, a, d: 0 }, { h: 10, q: 2, a: a * 2, d: -10 }],
});

describe('追加で読み込む', () => {
  it('保存したデータを明細に戻すと、同じ表に組み立て直せる', () => {
    const ds = buildDataset([rec('26', '2026-01-01', '1', 100), rec('03', '2026-01-02', '2', 50)], ['a.csv']);
    const back = buildDataset(datasetToRecs(ds), ds.files);
    expect(back.stores).toEqual(ds.stores);
    expect(back.dates).toEqual(ds.dates);
    expect([...back.facts.a].sort()).toEqual([...ds.facts.a].sort());
  });
  it('新しい日は足し、同じ店・日・商品は新しいほうで上書き', () => {
    const ds = buildDataset([rec('26', '2026-01-01', '1', 100)], ['a.csv']);
    const nx = appendDataset(ds, [rec('26', '2026-01-01', '1', 300), rec('26', '2026-01-02', '1', 10)], ['b.csv']);
    expect(nx.dates.map((d) => d.ymd)).toEqual(['2026-01-01', '2026-01-02']);
    const sum = (d: number) => nx.facts.a.reduce((s, x, k) => s + (nx.facts.d[k] === d ? x : 0), 0);
    expect(sum(0)).toBe(900);
    expect(sum(1)).toBe(30);
    expect(nx.files).toEqual(['a.csv', 'b.csv']);
  });
});

import { remapView } from '../lib/remap';
import { initialView } from '../state/store';
describe('組み立て直したあとの表の条件', () => {
  it('階層・除外・日・店を、コードと日付で新しい番号に付け直す', () => {
    const a = buildDataset([rec('26', '2026-01-02', '2', 100)], ['a.csv']);
    // 前に日と店と商品が増えると番号がずれる
    const b = appendDataset(a, [rec('03', '2026-01-01', '1', 10)], ['b.csv']);
    const v = { ...initialView, path: [0, 0, 0], ex: ['3:0'], store: 0, period: 'd:0' };
    const r = remapView(a, b, v);
    expect(b.stores[r.store!]).toBe('26');
    expect(r.period).toBe('r:2026-01-02:2026-01-02'); // 日の番号の期間は、暦の日に直して持つ（データが変わっても同じ日。UI75-08）
    const [, id] = r.ex![0].split(':').map(Number);
    expect(b.levels[3][id][2]).toBe('2');
    expect(r.path).toEqual([0, 0, 0]);
  });
});

import { sanitizeView } from '../lib/remap';
describe('前のデータがないときの表の条件', () => {
  it('今のデータの範囲にない店・日・除外・階層は外す', () => {
    const ds = buildDataset([rec('26', '2026-01-01', '1', 100)], []);
    const fix = sanitizeView(ds, { ...initialView, store: 3, period: 'd:9', ex: ['3:0', '3:7'], path: [5] });
    expect(fix).toEqual({ store: -1, period: 'all', from: 0, to: 0, ex: ['3:0'], path: [] });
    // 前の日の番号の書き方は、暦の日に直す（UI75-08）
    expect(sanitizeView(ds, { ...initialView, store: 0, period: 'd:0' })).toEqual({ period: 'r:2026-01-01:2026-01-01', from: 0, to: 0 });
  });
});
