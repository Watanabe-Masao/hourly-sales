// 推移：週のまとまり（暦の7日・曜日がそろう・足りない週は入れない）と、直近の週の動き
import { describe, expect, it } from 'vitest';
import { moveOf, shapeTrend, weekBlocks, weekLabel } from '../lib/trend';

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

describe('週ごとに足す', () => {
  it('日ごとの行を週にまとめ、全体と項目ごとに分ける', () => {
    const ds = days('2025-12-01', 14);
    const w = weekBlocks(ds, 13);
    const rows = [
      { k: 1, x: 0, q: 2, a: 200 }, { k: 1, x: 6, q: 1, a: 100 }, { k: 1, x: 7, q: 5, a: 500 },
      { k: 2, x: 13, q: 3, a: 300 }, { k: 2, x: 99, q: 9, a: 900 }, // 週の外の日は数えない
    ];
    const t = shapeTrend(rows, w, 1);
    expect(t.tot).toEqual([300, 800]);
    expect(t.kids.get(1)).toEqual([300, 500]);
    expect(t.kids.get(2)).toEqual([0, 300]);
    expect(shapeTrend(rows, w, 0).tot).toEqual([3, 8]);
  });
});

describe('構成比の並び', () => {
  it('その週の全体に占める割合。全体が 0 の週は 0', async () => {
    const { shareOf } = await import('../lib/trend');
    expect(shareOf([10, 30, 0], [100, 120, 0])).toEqual([0.1, 0.25, 0]);
  });
  it('全体が膨らんだ週でも、割合が同じなら動きなし（売上の差では伸びに見える）', async () => {
    const { shareOf } = await import('../lib/trend');
    const tot = [1000, 2000], kid = [100, 200]; // 全体も項目も2倍
    expect(moveOf(kid)!.diff).toBe(100);
    expect(moveOf(shareOf(kid, tot))!.diff).toBe(0);
  });
});
