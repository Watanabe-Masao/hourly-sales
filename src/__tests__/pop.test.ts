// 比べる顔ぶれ（取得実績・共通店舗・共通店舗・対応日）：同じデータでも、答えている問いが違う
import { describe, expect, it } from 'vitest';
import { buildDataset } from '../data/importer';
import type { Rec } from '../data/csv';
import { cmpSides, parseCmp, popNote, SD, type Pop } from '../lib/compare';
import { selRange } from '../lib/datesel';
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
    expect(s.popStores).toEqual({ common: [0, 1], onlyCur: [], onlyBase: [2] });
    expect(popNote(ds, s)).toMatch(/相手だけ：07店/);
  });
  it('共通店舗：両方にある店だけ（300→330、＋10%）。07店を両方の側から除く', () => {
    const s = side('st');
    expect([sum(s.cur), sum(s.base)]).toEqual([330, 300]);
    expect(popNote(ds, s)).toMatch(/共通2店舗（01店・05店）。07店を両方の側から除いています/);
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
  it('既定は取得実績（今までと同じ）。同じ日数なら対応日（i 番目の日どうし）も選べる', () => {
    const s = cmpSides(ds, parseCmp('p:r:2025-12-01:2025-12-07'), week, -1, ROOT)!;
    expect(s.pop).toBe('all');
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
