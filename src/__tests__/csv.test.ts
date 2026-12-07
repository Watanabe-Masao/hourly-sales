import { describe, it, expect } from 'vitest';
import { parseSalesCsv, splitCsv, codeName, CsvError } from '../data/csv';
import { buildDataset, storeOf } from '../data/importer';
import { shapeTable, tableSql, sortRows, effectiveEx, pathExcluded } from '../lib/agg';
import { rankColors } from '../ui/SalesTable';
import { periodDates, presets } from '../lib/period';
import { initialView } from '../state/store';

// 実データは使わない。形だけ同じ架空のCSV
const H1 = ['', '', '', '', '', '【取引時間】', '【取引時間】', '【取引時間】', '09:00', '09:00', '09:00', '10:00', '10:00', '10:00'];
const H2 = ['', '', '', '', '', '数量', '金額', '値引（金額）', '数量', '金額', '値引（金額）', '数量', '金額', '値引（金額）'];
const row = (d: string, item: string, v: string[]) => [d, '000061:果物', '000601:柑橘', '601010:温州みかん', item, ...v];
// 3行目の合計行は、明細の和から作る（本物の CSV と同じ。total を渡すと、その値にする）
const n = (x: string) => (x.trim() ? Number(x.replace(/,/g, '')) : 0);
const totalOf = (rows: string[][]) => ['【期間】', '【部門】', '【ライン】', '【クラス】', '【商品】', ...H1.slice(5).map((_, j) => String(rows.reduce((a, r) => a + n(r[5 + j] ?? ''), 0)))];
const csv = (rows: string[][], total = totalOf(rows)) => [H1, H2, total, ...rows].map((r) => r.map((x) => `"${x}"`).join(',')).join('\r\n');

describe('CSV の読み取り', () => {
  it('ダブルクォートとカンマを分けられる', () => {
    expect(splitCsv('"a,b","c"\n"d",e')).toEqual([['a,b', 'c'], ['d', 'e']]);
  });
  it('コードと名前を分ける（全角空白は半角に）', () => {
    expect(codeName('0261:みかん　箱')).toEqual(['0261', 'みかん 箱']);
  });
  it('時間帯ごとの値を読み、空の時間は飛ばす', () => {
    const r = parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', ['5', '1,000', '-50', '2', '400', '0', '3', '600', '-50'])]), '26');
    expect(r).toHaveLength(1);
    expect(r[0].label).toBe('12/31(水)');
    expect(r[0].hours).toEqual([{ h: 9, q: 2, a: 400, d: 0 }, { h: 10, q: 3, a: 600, d: -50 }]);
  });
  it('読めない数・小数は、黙って 0 にせず、行と列を添えてエラー', () => {
    const v = (x: string) => ['5', '1,000', '-50', '2', x, '0', '3', '600', '-50'];
    expect(() => parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', v('ABC'))], totalOf([])), '26', 'a.csv')).toThrow(/a\.csv 4行目・10列目（09:00 の金額）：数として読めません「ABC」/);
    expect(() => parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', v('400.5'))], totalOf([])), '26')).toThrow(/数として読めません「400.5」/);
    expect(() => parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', v('4,00'))], totalOf([])), '26')).toThrow(/数として読めません/);
  });
  it('空欄は 0（売れなかった時台）。カンマ区切り・マイナスは読む', async () => {
    const { cellNum } = await import('../data/csv');
    expect([cellNum(''), cellNum(' '), cellNum('1,234,567'), cellNum('-50'), cellNum('0')]).toEqual([0, 0, 1234567, -50, 0]);
    expect([cellNum('1.8'), cellNum('不明'), cellNum('12,34')]).toEqual([null, null, null]);
  });
  it('日付として読めない明細の行は、飛ばさずエラー（暦に無い日・曜日が合わない日も）', () => {
    const v = ['5', '1,000', '-50', '2', '400', '0', '3', '600', '-50'];
    expect(() => parseSalesCsv(csv([row('2026年02月31日(火)', '1:みかん', v)]), '26')).toThrow(/日付として読めません/);
    expect(() => parseSalesCsv(csv([row('2025年12月31日(木)', '1:みかん', v)]), '26')).toThrow(/日付として読めません/);
    expect(() => parseSalesCsv(csv([row('合計', '1:みかん', v)]), '26')).toThrow(/日付として読めません/);
    expect(parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', v), ['', '', '']]), '26')).toHaveLength(1); // 空の行は飛ばす
  });
  it('合計行と明細の和が合わないとエラー（ファイルの途中が欠けた・余分な行）', () => {
    const v = ['5', '1,000', '-50', '2', '400', '0', '3', '600', '-50'];
    const full = [row('2025年12月30日(火)', '1:みかん', v), row('2025年12月31日(水)', '1:みかん', v)];
    expect(parseSalesCsv(csv(full), '26')).toHaveLength(2);
    expect(() => parseSalesCsv(csv(full.slice(0, 1), totalOf(full)), '26', 'a.csv')).toThrow(/a\.csv：合計行（3行目）と明細の和が合いません（合計の数量：合計行 10・明細の和 5）/);
  });
  it('同じ時間帯の列が2つあればエラー。列が足りない行もエラー', () => {
    const v = ['5', '1,000', '-50', '2', '400', '0', '3', '600', '-50'];
    const dup = [H1.map((x) => (x === '10:00' ? '09:00' : x)), H2, totalOf([]), row('2025年12月31日(水)', '1:みかん', v)].map((r) => r.join(',')).join('\n');
    expect(() => parseSalesCsv(dup, '26')).toThrow(/9時の列が2つあります/);
    expect(() => parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', v.slice(0, 6))], totalOf([])), '26')).toThrow(/列が足りません/);
  });
  it('合計と時間帯の和が合わないとエラー', () => {
    expect(() => parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', ['9', '1,000', '-50', '2', '400', '0', '3', '600', '-50'])]), '26')).toThrow(CsvError);
  });
});

describe('データの組み立てと集計', () => {
  const recs = [
    ...parseSalesCsv(csv([row('2025年12月31日(水)', '1:みかん', ['5', '1,000', '-50', '2', '400', '0', '3', '600', '-50'])]), '26'),
    ...parseSalesCsv(csv([row('2026年01月01日(木)', '2:ぽんかん', ['1', '300', '0', '1', '300', '0', '', '', ''])]), '03'),
  ];
  const ds = buildDataset(recs, ['26/a.csv', '03/b.csv']);
  it('店・日・階層に番号を付ける', () => {
    expect(ds.stores).toEqual(['03', '26']);
    expect(ds.dates.map((d) => d.ymd)).toEqual(['2025-12-31', '2026-01-01']);
    expect(ds.levels[3].map((x) => x[0])).toEqual(['みかん', 'ぽんかん']);
    expect(ds.hours).toEqual([9, 10]);
  });
  it('店コードはフォルダ名か、ファイル名の _ の前。フォルダが1段だけは受け付けない', () => {
    expect(storeOf('top/26/26_2601.csv')).toBe('26');
    expect(storeOf('a/top/26/26_2601.csv')).toBe('26');
    expect(storeOf('03_2512.csv')).toBe('03');
    expect(() => storeOf('26/26_2601.csv')).toThrow(/フォルダが1段だけ/);
    expect(() => storeOf('data/03_2512.csv')).toThrow(/まとめのフォルダ／店コードのフォルダ／ファイル.csv/);
  });
  it('店コードが決まらない・数字でない・食い違うものは受け付けない（別の店として二重に数えないように）', () => {
    expect(() => storeOf('2601.csv')).toThrow(/店コードが分かりません/);
    expect(() => storeOf('売上_2601.csv')).toThrow(/店コードが分かりません/);
    expect(() => storeOf('top/本店/26_2601.csv')).toThrow(/数字ではありません/);
    expect(() => storeOf('top/26/03_2601.csv')).toThrow(/違います/);
    expect(storeOf('top/26/2601.csv')).toBe('26');
  });
  it('期間の候補と日の絞り込み', () => {
    expect(presets(ds).map((p) => p.key)).toEqual(['all', 'ny', 'm:2025-12', 'm:2026-01']);
    expect(periodDates(ds, 'm:2026-01')).toEqual([1]);
  });
  it('列が時間帯のとき、範囲の外は合計に入れない', () => {
    const v = { ...initialView, axis: 'hour' as const, h1: 10, h2: 10, flat: 3 };
    expect(tableSql(ds, v)).toContain('GROUP BY 1, 2, 3');
    const t = shapeTable(ds, v, [
      { id: 0, k: 9, q: 2, a: 400, disc: 0, dx: 0 },
      { id: 0, k: 10, q: 3, a: 600, disc: -50, dx: -46.3 },
    ]);
    expect(t.tot[1]).toBe(600);
    expect(t.totCol.get(9)![1]).toBe(400);
    expect(sortRows(ds, v, t.rows)[0].id).toBe(0);
  });
  it('外した行は自分の値を見せるが、合計には入れない', () => {
    const v = { ...initialView, flat: 3, ex: ['3:1'] };
    expect(tableSql(ds, v)).toContain('(item = 1) AS x');
    const t = shapeTable(ds, v, [
      { id: 0, k: 0, x: false, q: 2, a: 400, disc: 0, dx: 0 },
      { id: 1, k: 0, x: true, q: 1, a: 100, disc: 0, dx: 0 },
    ]);
    expect(t.tot[1]).toBe(400);
    expect(t.rows.find((r) => r.id === 1)).toMatchObject({ ex: 'own', t: [1, 100, 0, 0] });
  });
  it('中身の一部を外した行は、外した分を引く', () => {
    const v = { ...initialView, ex: ['3:1'] };
    const t = shapeTable(ds, v, [
      { id: 0, k: 0, x: false, q: 2, a: 400, disc: 0, dx: 0 },
      { id: 0, k: 0, x: true, q: 1, a: 100, disc: 0, dx: 0 },
    ]);
    expect(t.rows[0].ex).toBeNull();
    expect(t.rows[0].t[1]).toBe(400);
  });
  it('開いている階層とその上の除外は、表でも無視する', () => {
    const v = { ...initialView, path: [0], ex: ['0:0', '3:1'] };
    expect(effectiveEx(ds, v)).toEqual(['3:1']);
    expect(pathExcluded(ds, v)).toBe(true);
    expect(tableSql(ds, v)).toContain('(item = 1) AS x');
    expect(tableSql(ds, v)).not.toContain('dept = 0) AS x');
  });
  it('色は外す前の順位で決める（外しても他の行の色は変わらない）', () => {
    const z = (id: number, a: number, ex: 'own' | null = null) => ({ id, t: [0, a, 0, 0] as [number, number, number, number], ex });
    const before = rankColors([z(1, 300), z(2, 200), z(3, 100)]);
    const after = rankColors([z(1, 300, 'own'), z(2, 200), z(3, 100)]);
    expect(after.get(2)).toBe(before.get(2));
    expect(after.get(3)).toBe(before.get(3));
  });
  it('差（比べる期間との差）で並べ替える。外した行と比べられない行は後ろ', () => {
    const v = { ...initialView, flat: 3, sk: 'chg', sd: 'd' as const, sx: true };
    const row = (id: number, a: number, ex: 'own' | null = null) => ({ id, t: [1, a, 0, 0] as [number, number, number, number], c: new Map(), ex });
    const base = new Map([[0, [1, 100, 0, 0] as [number, number, number, number]], [1, [1, 50, 0, 0] as [number, number, number, number]], [2, [1, 10, 0, 0] as [number, number, number, number]]]);
    const r = sortRows(ds, v, [row(0, 120), row(1, 150), row(2, 500, 'own')], base);
    expect(r.map((x) => x.id)).toEqual([1, 0, 2]);
  });
});
