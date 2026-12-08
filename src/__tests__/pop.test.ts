// 比べる顔ぶれ（取得実績・共通店舗・共通店舗・対応日）：同じデータでも、答えている問いが違う
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { cmpSides, parseCmp, popNote, SD, type Pop } from '../lib/compare';
import { selRange } from '../lib/datesel';
import { buckets, mapBucket } from '../lib/grain';
import { ROOT } from '../lib/scope';

// 前週（12/1〜7）：01店 100・05店 200・07店 300（千円。1日あたりに割る）。今週（12/8〜14）：01店 110・05店 220・07店は未取込
const recs: Rec[] = [];
const put = (store: string, from: number, total: number) => {
  for (let k = 0; k < 7; k++) {
    const ymd = `2025-12-${String(from + k).padStart(2, '0')}`;
    recs.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: (total * 1000) / 7, d: 0 }] });
  }
};
put('01', 1, 100); put('05', 1, 200); put('07', 1, 300); put('01', 8, 110); put('05', 8, 220);
const ds = buildDataset(recs, ['t.csv']);
const amt = new Map<number, number>();
for (let i = 0; i < ds.facts.d.length; i++) { const k = ds.facts.store[i] * SD + ds.facts.d[i]; amt.set(k, (amt.get(k) ?? 0) + ds.facts.a[i]); }
const sum = (sds: number[]) => Math.round(sds.reduce((t, x) => t + (amt.get(x) ?? 0), 0) / 1000);
const week = selRange(ds, '2025-12-08', '2025-12-14');
const side = (pop: Pop) => cmpSides(ds, parseCmp('wk'), week, -1, ROOT, pop)!;

describe('3つの比べ方（審査の例：600→330 と 300→330）', () => {
  it('取得実績：取り込めた売上どうし（600→330、−45%）', () => {
    const s = side('all');
    expect([sum(s.cur), sum(s.base)]).toEqual([330, 600]);
    expect(s.popStores).toEqual({ common: [0, 1], onlyCur: [], onlyBase: [2], used: [0, 1], noPair: [] });
    expect(popNote(ds, s)).toMatch(/相手だけ：07店/);
  });
  it('共通店舗：両方にある店だけ（300→330、＋10%）。07店を両方の側から除く', () => {
    const s = side('st');
    expect([sum(s.cur), sum(s.base)]).toEqual([330, 300]);
    expect(popNote(ds, s)).toMatch(/両方の側に記録がある店 2店（01店・05店）。07店は片方にしか記録が無いので除いています/);
    expect(popNote(ds, s)).toMatch(/比べた店×日：今 14\/14・相手 14\/21/);
    expect(s.pairs).toBeNull();
  });
  it('共通店舗・対応日：同じ店で、対応する日の両方に記録がある組だけ（前週の既定）', () => {
    const s = cmpSides(ds, parseCmp('wk'), week, -1, ROOT)!;
    expect(s.pop).toBe('pair');
    expect([sum(s.cur), sum(s.base)]).toEqual([330, 300]);
    expect(s.pairs).toMatchObject({ n: 7, want: 7 });
  });
  it('共通店舗でも日数が違えば、上の数字は1日平均でそろえる', () => {
    // 今週の 05店を 3日だけにすると、共通店舗でも記録のある日の数（店をまたいで同じ日は1日）は同じ7日。05店の日が減る
    const ds2 = buildDataset(recs.filter((r) => !(r.store === '01' && r.ymd >= '2025-12-11')), ['t.csv']);
    const s = cmpSides(ds2, parseCmp('wk'), selRange(ds2, '2025-12-08', '2025-12-14'), 0, ROOT, 'st')!;
    expect([s.curDays, s.baseDays]).toEqual([3, 7]);
    expect(s.perDay).toBe(true);
    expect(cmpSides(ds2, parseCmp('wk'), selRange(ds2, '2025-12-08', '2025-12-14'), 0, ROOT, 'pair')!.perDay).toBe(false);
  });
});

describe('選んだ期間と並べるとき', () => {
  it('既定は「両方にある店だけ」（比べるで変えるのは期間だけ。店の顔ぶれもそろえる）。同じ日数なら対応日（i 番目の日どうし）も選べる', () => {
    const s = cmpSides(ds, parseCmp('p:r:2025-12-01:2025-12-07'), week, -1, ROOT)!;
    expect(s.pop).toBe('st');
    expect(s.popAvail).toEqual(['all', 'st', 'pair']);
    const p = cmpSides(ds, parseCmp('p:r:2025-12-01:2025-12-07'), week, -1, ROOT, 'pair')!;
    expect([sum(p.cur), sum(p.base)]).toEqual([330, 300]);
  });
  it('長さの違う期間は対応日を作れない：共通店舗で比べ、理由を出す', () => {
    const s = cmpSides(ds, parseCmp('p:r:2025-12-01:2025-12-05'), week, -1, ROOT, 'pair')!;
    expect(s.popAvail).toEqual(['all', 'st']);
    expect(s.pop).toBe('st');
    expect(s.popFall).toMatch(/長さの違う期間/);
  });
  it('店・項目を並べるときは、顔ぶれを選ばない', () => {
    expect(cmpSides(ds, parseCmp('st:1'), week, 0, ROOT)!.pop).toBeNull();
    expect(cmpSides(ds, parseCmp('n:0:0'), week, -1, ROOT)!.pop).toBeNull();
  });
});

// 審査の例（UI76-03）：01店は両週の月・火に記録、05店は前週の月曜と今週の火曜だけ
const recs3: Rec[] = [];
const one = (store: string, ymd: string, a: number) => recs3.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: a * 1000, d: 0 }] });
one('01', '2025-12-01', 100); one('01', '2025-12-02', 100); one('01', '2025-12-08', 110); one('01', '2025-12-09', 110);
one('05', '2025-12-01', 200); one('05', '2025-12-09', 220);
const ds3 = buildDataset(recs3, ['t.csv']);
const amt3 = new Map<number, number>();
for (let i = 0; i < ds3.facts.d.length; i++) { const k = ds3.facts.store[i] * SD + ds3.facts.d[i]; amt3.set(k, (amt3.get(k) ?? 0) + ds3.facts.a[i]); }
const sum3 = (sds: number[]) => Math.round(sds.reduce((t, x) => t + (amt3.get(x) ?? 0), 0) / 1000);
const wk3 = selRange(ds3, '2025-12-08', '2025-12-09');

describe('UI76 の受入', () => {
  it('T76-04・05 両方にある店（2店）と、対応日で比べた店（1店）を分ける。相手だけの記録も除いた数に入れる', () => {
    const st = cmpSides(ds3, parseCmp('wk'), wk3, -1, ROOT, 'st')!;
    expect([sum3(st.base), sum3(st.cur)]).toEqual([400, 440]);
    const p = cmpSides(ds3, parseCmp('wk'), wk3, -1, ROOT, 'pair')!;
    expect([sum3(p.base), sum3(p.cur)]).toEqual([200, 220]);
    expect(p.popStores).toMatchObject({ common: [0, 1], used: [0], noPair: [1] });
    expect(p.popCount).toEqual({ curUsed: 2, curAll: 3, baseUsed: 2, baseAll: 3 });
    expect(p.pairs!.full).toBe(false);
    const note = popNote(ds3, p);
    expect(note).toMatch(/両方の側に記録がある店 2店/);
    expect(note).toMatch(/対応日の両方に記録がある組で比べた店 1店（対応する日が無く除いた店：05店）|対応する日の両方に記録がある組で比べた店 1店（対応する日が無く除いた店：05店）/);
    expect(note).toMatch(/今 1件・相手 1件の記録を除いています/);
  });
  it('T76-01・02 比べる組が0でも、比べ方の切り替え（選べるもの）は作る', () => {
    // 01店は前週だけ、05店は今週だけ：共通店舗も対応日も0
    const r: Rec[] = [];
    const add = (store: string, ymd: string) => r.push({ store, ymd, label: ymd.slice(5), dept: ['61', '果物'], line: ['611', 'L'], cls: ['6111', 'C'], item: ['1', 'みかん'], hours: [{ h: 10, q: 1, a: 1000, d: 0 }] });
    add('01', '2025-12-01'); add('05', '2025-12-08');
    const d = buildDataset(r, ['t.csv']);
    const s = cmpSides(d, parseCmp('wk'), selRange(d, '2025-12-08', '2025-12-08'), -1, ROOT, 'pair')!;
    expect(s.cur).toEqual([]);
    expect(s.popAvail).toEqual(['all', 'st', 'pair']);
    expect(cmpSides(d, parseCmp('wk'), selRange(d, '2025-12-08', '2025-12-08'), -1, ROOT, 'all')!.cur).toHaveLength(1);
  });
  it('T76-03 選んだ期間の対応日：日の対応（i 番目の日どうし）を持ち、曜日のずれを数える', () => {
    const s = cmpSides(ds, parseCmp('p:r:2025-12-02:2025-12-08'), week, -1, ROOT, 'pair')!;
    expect(s.dayMap!.get('2025-12-08')).toBe('2025-12-02');
    expect(s.dayMap!.get('2025-12-14')).toBe('2025-12-08');
    expect(s.wdDiff).toBe(7);
    expect(popNote(ds, s)).toMatch(/曜日の違う日どうしを対応させています（7日）/);
    // 週の枠：基準の週の枠に対応する日で相手の枠を作る（相手の暦で週を作り直さない。日数が同じ）
    const bc = buckets(ds, s.curYmds, 'w'), bb = bc.map((b) => mapBucket(ds, b, (y) => s.dayMap!.get(y) ?? null));
    expect(bc.map((b) => b.ymds.length)).toEqual(bb.map((b) => b.ymds.length));
    expect(bb[0].ymds[0]).toBe('2025-12-02');
    // 前週は曜日がそろう
    expect(side('pair').wdDiff).toBe(0);
  });
  it('T76-09・UI76-05 長さの違う期間：選んだ方式（対応日）と実際（共通店舗）を両方持つ', () => {
    const s = cmpSides(ds, parseCmp('p:r:2025-12-01:2025-12-05'), week, -1, ROOT, 'pair')!;
    expect([s.popAsked, s.pop]).toEqual(['pair', 'st']);
  });
});
