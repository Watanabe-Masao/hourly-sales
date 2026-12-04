import { describe, it, expect } from 'vitest';
import type { Dataset } from '../data/importer';
import { ancestors, coversNode, exWhere, reach, shapePanel, siblings, squarify, sumAt, ROOT, type Row } from '../lib/scope';

// 架空の階層：部門0（ライン0：クラス0：商品0,1）、部門1（ライン1：クラス1：商品2）
const ds = {
  stores: ['26'], hours: [9, 10, 11],
  dates: [{ ymd: '2026-01-01', label: '1/1(木)' }, { ymd: '2026-01-02', label: '1/2(金)' }],
  levels: [
    [['果物', -1, '61'], ['野菜', -1, '62']],
    [['柑橘', 0, '601'], ['葉物', 1, '701']],
    [['みかん', 0, '6010'], ['ほうれん草', 1, '7010']],
    [['温州', 0, '1'], ['小玉', 0, '2'], ['ほうれん草束', 1, '3']],
  ],
} as unknown as Dataset;

describe('パネルの範囲', () => {
  it('上の階層を全部門から順に返す', () => {
    expect(ancestors(ds, [3, 1])).toEqual([ROOT, [0, 0], [1, 0], [2, 0]]);
    expect(ancestors(ds, ROOT)).toEqual([]);
  });
  it('自分か上の階層かを判定する', () => {
    expect(coversNode(ds, [0, 0], [3, 1])).toBe(true);
    expect(coversNode(ds, [0, 1], [3, 1])).toBe(false);
    expect(coversNode(ds, [3, 1], [0, 0])).toBe(false);
  });
  it('開いた項目自身やその上の除外は無視する', () => {
    expect(exWhere(ds, ['0:0', '3:2'], [1, 0])).toEqual(['item <> 2']);
    expect(exWhere(ds, ['0:0', '3:2'])).toEqual(['dept <> 0', 'item <> 2']);
  });
  it('同じ親の項目を並べる', () => {
    expect(siblings(ds, [3, 0])).toEqual([0, 1]);
    expect(siblings(ds, [0, 1])).toEqual([0, 1]);
  });
  it('内訳ごとの時間別・日別にまとめ、選んだ時間だけ合計する', () => {
    const r = (k: number, x: number, a: number): Row => ({ k, x, q: 1, a, disc: 0, dx: 0 });
    const p = shapePanel(ds, { node: [2, 0], store: -1, dates: [0, 1], hours: [9, 10] },
      [r(0, 9, 100), r(0, 11, 50), r(1, 10, 30)], [r(0, 0, 70), r(1, 1, 30)], { pq: 9, pa: 900, pd: 0, px: 0, q: 20, a: 2000, disc: 0, dx: 0 });
    expect(p.CL).toBe(3);
    expect(p.byH.map((c) => c[1])).toEqual([100, 30, 50]);
    expect(p.cell[1]).toBe(130); // 11時台は範囲の外
    expect(p.byD.map((c) => c[1])).toEqual([70, 30]);
    expect(p.parT[1]).toBe(900);
    expect(sumAt(p.kidsH.get(0)!, [0, 2])[1]).toBe(150);
  });
  it('累積が半分・8割に届く位置', () => {
    expect(reach([10, 30, 40, 20], 0.5)).toBe(2);
    expect(reach([10, 30, 40, 20], 0.8)).toBe(2);
    expect(reach([0, 0], 0.5)).toBeNull();
  });
  it('ツリーマップの面積は値に比例し、全体を埋める', () => {
    const t = squarify([{ a: 60 }, { a: 30 }, { a: 10 }], 0, 0, 10, 10);
    expect(t).toHaveLength(3);
    t.forEach((x, i) => expect(x.w * x.h).toBeCloseTo([60, 30, 10][i]));
  });
});
