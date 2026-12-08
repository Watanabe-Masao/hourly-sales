// 推移：週のまとまり（暦の7日・曜日がそろう・足りない週は入れない）と、直近の週の動き
import { describe, expect, it } from 'vitest';
import { dayBlocks, moveOf, sameDowBlocks, shapeTrend, shareOf, trendModes, weekBlocks, weekLabel } from '../lib/trend';

const days = (from: string, n: number, skip: string[] = []) => {
  const out: { ymd: string }[] = [];
  const d = new Date(from + 'T00:00:00Z');
  for (let i = 0; i < n; i++) { const y = d.toISOString().slice(0, 10); if (!skip.includes(y)) out.push({ ymd: y }); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
};

describe('週のまとまり', () => {
  it('最後の日から7日ずつさかのぼり、古い順に返す。足りない週は入れない', () => {
    const ds = days('2025-12-01', 62); // 12/1〜1/31
    const w = weekBlocks(ds, ds.length - 1);
    expect(w.length).toBe(8); // 62日＝8週と6日。最初の6日（12/1〜12/6）は入れない
    expect(weekLabel(w[7])).toBe('1/25〜1/31');
    expect(weekLabel(w[0])).toBe('12/7〜12/13');
    expect(w.every((x) => x.dates.length === 7)).toBe(true);
    expect(weekLabel(w[3], true)).toBe('12/28');
  });

  it('途中の日を最後にすると、そこから数える', () => {
    const ds = days('2025-12-01', 62);
    const w = weekBlocks(ds, 23); // 12/24
    expect(weekLabel(w[w.length - 1])).toBe('12/18〜12/24');
    expect(w.length).toBe(3); // 12/4〜、12/11〜、12/18〜（その前は 11/27〜 でデータの外）
  });

  it('休みでデータの無い日があっても、暦の7日で区切る', () => {
    const ds = days('2025-12-22', 21, ['2026-01-01']); // 1/1 が無い
    const w = weekBlocks(ds, ds.length - 1);
    expect(w.map((x) => x.dates.length)).toEqual([7, 6, 7]);
    expect(weekLabel(w[1])).toBe('12/29〜1/4');
  });

  it('多くても max 週まで。データが1週に満たなければ空', () => {
    const ds = days('2025-01-01', 200);
    expect(weekBlocks(ds, 199, 8).length).toBe(8);
    expect(weekBlocks(days('2025-12-01', 5), 4)).toEqual([]);
  });
});

describe('直近の週の動き', () => {
  it('差・比・同じ向きが続いた週の数', () => {
    expect(moveOf([100, 110, 120, 150])).toEqual({ cur: 150, prev: 120, diff: 30, rate: 0.25, streak: 3 });
    const m = moveOf([100, 130, 120, 90])!;
    expect(m.diff).toBe(-30);
    expect(m.rate).toBeCloseTo(-0.25);
    expect(m.streak).toBe(-2); // 130→120→90 と2週続けて下がっている
  });
  it('向きが変わったら、そこから数え直す', () => {
    expect(moveOf([100, 90, 80, 85])!.streak).toBe(1);
    expect(moveOf([80, 80])!.streak).toBe(0);
  });
  it('前の週が 0 なら比は出さない。1週だけなら動きは出さない', () => {
    expect(moveOf([0, 50])!.rate).toBeNull();
    expect(moveOf([50])).toBeNull();
  });
});

// 記録のある（店・日）：週に入る日すべてに、その店の記録がある形
const haveAll = (w: { dates: number[] }[], stores: number[], skip: [number, number][] = []) =>
  w.flatMap((x) => x.dates).flatMap((d) => stores.filter((s) => !skip.some(([sd, ss]) => sd === d && ss === s)).map((s) => ({ x: d, s })));

describe('週ごとに足す', () => {
  it('日ごとの行を週にまとめ、全体と項目ごとに分ける', () => {
    const ds = days('2025-12-01', 14);
    const w = weekBlocks(ds, 13);
    const rows = [
      { k: 1, x: 0, s: 0, q: 2, a: 200 }, { k: 1, x: 6, s: 0, q: 1, a: 100 }, { k: 1, x: 7, s: 0, q: 5, a: 500 },
      { k: 2, x: 13, s: 0, q: 3, a: 300 }, { k: 2, x: 99, s: 0, q: 9, a: 900 }, // 週の外の日は数えない
    ];
    const t = shapeTrend(rows, haveAll(w, [0]), w, ds, 1);
    expect(t.tot).toEqual([300, 800]);
    expect(t.kids.get(1)).toEqual([300, 500]);
    expect(t.kids.get(2)).toEqual([0, 300]);
    expect(shapeTrend(rows, haveAll(w, [0]), w, ds, 0).tot).toEqual([3, 8]);
    expect(t.ok).toEqual([true, true]);
    expect([t.have, t.full]).toEqual([[7, 7], 7]);
    expect(t.pair(1)!.tot).toEqual([300, 800]); // 欠けが無ければ、そろう分＝全部
    expect(t.pair(0)).toBeNull();
  });
});

describe('記録の欠けた週', () => {
  // 2店・2週。A と B が毎日 同じだけ売れる（どちらの週も構成比は 50%：50%）
  const ds = days('2025-12-01', 14);
  const w = weekBlocks(ds, 13);
  const even = (skip: [number, number][]) => w.flatMap((x) => x.dates).flatMap((d) => [0, 1].flatMap((s) =>
    (skip.some(([sd, ss]) => sd === d && ss === s) ? [] : [{ k: 1, x: d, s, q: 1, a: 100 }, { k: 2, x: d, s, q: 1, a: 100 }])));

  it('ある店の水曜が片方の週だけ欠けても、そろう分で比べれば動きは出ない', () => {
    const skip: [number, number][] = [[9, 1]]; // 2週目の水曜（12/10）の、店1 の記録が無い
    const t = shapeTrend(even(skip), haveAll(w, [0, 1], skip), w, ds, 1);
    expect(t.tot).toEqual([2800, 2600]); // そのまま足すと、2週目が減って見える
    expect([t.have, t.full, t.ok]).toEqual([[14, 13], 14, [true, false]]);
    const p = t.pair(1)!;
    expect(p.n).toBe(13);
    // そろう分の日の数（1日平均の分母）：店0 は7日そろい、店1 も水曜以外はそろうので、曜日は7つ（UI74-10）
    expect(p.days).toBe(7);
    expect(p.tot).toEqual([2600, 2600]); // 1週目からも、店1 の水曜を外して比べる
    expect(p.kid(1)).toEqual([1300, 1300]);
    expect(moveOf(t.tot, t.ok, p.tot)!.diff).toBe(0);
  });

  it('片方の項目だけが、その日に売れていた形でも、構成比は動かない', () => {
    // 店1 は A だけを売る店、店0 は B だけ。2週目の水曜に店1 の記録が欠ける
    const skip: [number, number][] = [[9, 1]];
    const rows = w.flatMap((x) => x.dates).flatMap((d) => [{ k: 2, x: d, s: 0, q: 1, a: 100 }, ...(d === 9 ? [] : [{ k: 1, x: d, s: 1, q: 1, a: 100 }])]);
    const t = shapeTrend(rows, haveAll(w, [0, 1], skip), w, ds, 1);
    const p = t.pair(1)!, [a0, a1] = p.kid(1);
    expect(a0 / p.tot[0]).toBeCloseTo(a1 / p.tot[1]); // そろう分では、A の構成比は同じ
    expect(t.kids.get(1)![1] / t.tot[1]).toBeLessThan(0.5); // そのまま割ると、A が下がって見える
  });

  it('売上が無いだけの日（記録はある）は、欠けとしない', () => {
    const rows = [{ k: 1, x: 0, s: 0, q: 1, a: 100 }, { k: 1, x: 7, s: 0, q: 1, a: 100 }]; // この項目は月曜しか売れない
    const t = shapeTrend(rows, haveAll(w, [0]), w, ds, 1);
    expect(t.ok).toEqual([true, true]);
  });

  it('「続けて伸びている」は、欠けのある週で止める', () => {
    expect(moveOf([100, 110, 120, 150], [true, true, true, true])!.streak).toBe(3);
    expect(moveOf([100, 110, 120, 150], [true, false, true, true])!.streak).toBe(1); // 110 の週に欠け：120→150 だけ
    expect(moveOf([100, 110, 120, 150], [false, true, true, true])!.streak).toBe(2);
    expect(moveOf([100, 110, 120, 150], [true, true, true, false], [100, 110])!).toMatchObject({ diff: 10, streak: 1 }); // 直近に欠け：そろう分の差だけ
  });
});

describe('構成比の並び', () => {
  it('その週の全体に占める割合。全体が 0 の週は出さない', () => {
    expect(shareOf([10, 30, 0], [100, 60, 0])).toEqual([0.1, 0.5, null]);
  });
  it('マイナスの項目がある週は出さない（0 に置きかえて割らない）', () => {
    // A が 100円、B が −50円：全体は 50円。A を 200% としない
    const tot = [150, 50], bad = [false, true];
    expect(shareOf([100, 100], tot, bad)).toEqual([100 / 150, null]);
    expect(shareOf([50, -50], tot, bad)).toEqual([50 / 150, null]);
    expect(shareOf([-5], [100])).toEqual([null]); // その項目がマイナスなら、bad が無くても出さない
  });
  it('週の中にマイナスの項目があるかを返す。金額はそのまま足す', () => {
    const ds = days('2025-12-01', 14), w = weekBlocks(ds, 13);
    const rows = [{ k: 1, x: 0, s: 0, q: 1, a: 100 }, { k: 2, x: 0, s: 0, q: 1, a: 50 }, { k: 1, x: 7, s: 0, q: 1, a: 100 }, { k: 2, x: 7, s: 0, q: -1, a: -50 }];
    const t = shapeTrend(rows, haveAll(w, [0]), w, ds, 1);
    expect(t.tot).toEqual([150, 50]);
    expect(t.neg).toEqual([false, true]);
    expect(t.pair(1)!.neg).toBe(true);
  });
});

describe('推移の1日平均（UI74-10）', () => {
  it('ある曜日が両方の店で片方の週だけ欠けると、そろう分の日は6日', () => {
    const ds = days('2025-12-01', 14);
    const w = weekBlocks(ds, 13);
    const skip: [number, number][] = [[9, 0], [9, 1]];
    const rows = w.flatMap((x) => x.dates).flatMap((d) => [0, 1].flatMap((s) => (skip.some(([sd, ss]) => sd === d && ss === s) ? [] : [{ k: 1, x: d, s, q: 1, a: 100 }])));
    const t = shapeTrend(rows, haveAll(w, [0, 1], skip), w, ds, 1);
    expect(t.pair(1)!.days).toBe(6);
  });
});

describe('推移の並べ方（日別・同曜日別・週別）', () => {
  const ds = days('2025-12-01', 62); // 12/1〜1/31
  const ix = (y: string) => ds.findIndex((d) => d.ymd === y);
  it('7日より短い区間は同曜日別と日別（週別は出さない）。7日以上は週別と日別', () => {
    expect(trendModes(['2025-12-30', '2025-12-31'])).toEqual(['s', 'd']);
    expect(trendModes(['2025-12-31'])).toEqual(['s', 'd']);
    expect(trendModes(Array.from({ length: 7 }, (_, i) => `2025-12-${25 + i}`))).toEqual(['w', 'd']);
  });
  it('同曜日別：選んだ区間（火・水）と同じ曜日を1週ずつさかのぼる', () => {
    const b = sameDowBlocks(ds, ['2025-12-30', '2025-12-31']);
    expect(b.map((x) => weekLabel(x))).toEqual(['12/2〜12/3', '12/9〜12/10', '12/16〜12/17', '12/23〜12/24', '12/30〜12/31']);
    expect(b.every((x) => x.dates.length === 2)).toBe(true);
  });
  it('日別：最後の日から1日ずつ。1日の名前は曜日つき', () => {
    const b = dayBlocks(ds, ix('2025-12-31'));
    expect(b).toHaveLength(14);
    expect(weekLabel(b[13])).toBe('12/31(水)');
    expect(weekLabel(b[0])).toBe('12/18(木)');
  });
  it('日別でも、前の日とはそろう店だけで比べる', () => {
    const b = dayBlocks(ds, ix('2025-12-31'), 2);
    const rows = [{ k: 1, x: b[0].dates[0], s: 0, a: 100, q: 1 }, { k: 1, x: b[1].dates[0], s: 0, a: 150, q: 1 }, { k: 1, x: b[1].dates[0], s: 1, a: 999, q: 1 }];
    const have = [{ x: b[0].dates[0], s: 0 }, { x: b[1].dates[0], s: 0 }, { x: b[1].dates[0], s: 1 }];
    const t = shapeTrend(rows, have, b, ds, 1);
    expect(t.pair(1)!.tot).toEqual([100, 150]);
  });
});
