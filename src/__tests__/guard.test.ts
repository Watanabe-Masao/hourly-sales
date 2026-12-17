// 画面（src/ui）が、指標を自分で計算していないかを調べる（metrics.ts の決まり）。
// 新しく画面を書くときに、割り算や 0 への置きかえで数字を作ってしまうのを防ぐ
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../ui', import.meta.url).pathname;
const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
const all = files(root).map((p) => ({ p: p.slice(root.length + 1), s: readFileSync(p, 'utf-8') }));

describe('画面は指標を自分で計算しない', () => {
  it('前からの計算の入り口（shareOk・unitPrice・pctTxt・agg の discRate・scope の reach）を使わない。metrics.ts を使う', () => {
    const bad: string[] = [];
    for (const { p, s } of all) {
      for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
        const names = m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]);
        const from = m[2];
        const hit = names.filter((n) => (/\/net$/.test(from) && ['shareOk', 'unitPrice', 'pctTxt', 'shapeOk'].includes(n)) || (/\/agg$/.test(from) && n === 'discRate') || (/\/scope$/.test(from) && n === 'reach'));
        if (hit.length) bad.push(`${p}: ${hit.join(', ')} from ${from}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('割合を自分で % の文字にしない（幅や目盛りの位置は別）', () => {
    const bad: string[] = [];
    for (const { p, s } of all) s.split('\n').forEach((l, i) => {
      if (/\*\s*100\)\.toFixed\(/.test(l) && !/width|className="tax"/.test(l)) bad.push(`${p}:${i + 1}`);
    });
    expect(bad).toEqual([]);
  });
  it('比の計算は正本（metrics.ts の diffRate）を使う。compare.ts の ratio を画面で使わない（UI71b-06）', () => {
    const bad = all.filter(({ s }) => /import\s*\{[^}]*\bratio\b[^}]*\}\s*from\s*'[^']*compare'/.test(s)).map(({ p }) => p);
    expect(bad).toEqual([]);
  });
  it('棒の高さを絶対値だけで決めない（マイナスが上向きになる）。符号つきの位置は GraphB の signedAt で決める（R09・UI71b-01）', () => {
    const bad: string[] = [];
    for (const { p, s } of all) s.split('\n').forEach((l, i) => {
      if (/height/.test(l) && /Math\.abs/.test(l) && !/signedAt = /.test(l)) bad.push(`${p}:${i + 1}`);
    });
    expect(bad).toEqual([]);
  });
  it('合計・1日平均は metrics.ts の scaled・shownCell だけで計算する。画面で日数で割らない（UI74：二重の割り算を防ぐ）', () => {
    const bad: string[] = [];
    for (const { p, s } of all) s.split('\n').forEach((l, i) => {
      if (/perDayCell\(|\/\s*(recDays\(|hDays\b|hDen\b|recN\(|n\b(?!\w))/.test(l) && !/\/\/|\/\*/.test(l.trim().slice(0, 2))) bad.push(`${p}:${i + 1}: ${l.trim().slice(0, 80)}`);
    });
    expect(bad).toEqual([]);
  });
  it('推移の分母は、その結果を問い合わせたときの週・店から数える。今の条件（sc・dsc・外の weeks）を混ぜない（UI74b-01）', () => {
    const { s } = all.find((x) => x.p.endsWith('CellPanel.tsx'))!;
    const i = s.indexOf("{vw === 't' && hasT && (() => {"), j = s.indexOf('})()}', i);
    const seg = s.slice(i, j);
    expect(seg).toContain('const weeks = td.weeks');
    expect(seg.match(/recDays\([^)]*\)/g)).toEqual(['recDays(ds, td.store, w.dates)']);
    expect(/\b(sc|dsc)\.(store|hours)\b/.test(seg)).toBe(false);
    // 失敗・集計中・古い結果は描かない（UI74b-01）
    expect(seg).toContain('if (tq.error) return');
    expect(seg).toContain('if (tq.loading || !tq.fresh || !td || !t || stale || !data) return');
  });
  it('期間の意味は datesel.ts（正本）から読む。画面で日の並びから暦・範囲を推さない（UI72c-02・UI73-07）', () => {
    const bad: string[] = [];
    for (const { p, s } of all) {
      for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
        const names = m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]);
        const hit = names.filter((n) => ['periodDates', 'viewDays', 'calendarOfPeriod', 'calendarOf', 'datesPeriod'].includes(n));
        if (hit.length) bad.push(`${p}: ${hit.join(', ')} from ${m[2]}`);
      }
      s.split('\n').forEach((l, i) => { if (/\.dates\.join\(\)\s*[!=]==/.test(l)) bad.push(`${p}:${i + 1}: 日の並びで期間を比べない（sameSel を使う）`); });
    }
    expect(bad).toEqual([]);
  });
  it('画面で日の番号の期間（d:・s:・custom）を新しく作らない。期間は暦の日（r:・y:）で持つ（UI75-08）', () => {
    const bad: string[] = [];
    for (const { p, s } of all) s.split('\n').forEach((l, i) => { if (/period: `d:|period: 's:|'s:' \+|period: 'custom'/.test(l)) bad.push(`${p}:${i + 1}`); });
    expect(bad).toEqual([]);
  });
  it('画面で差・増減率・要因を計算し直さない。比較結果の正本（cmpres.ts・agg.ts の cmpVal・numVal）から読む', () => {
    const bad: string[] = [];
    for (const { p, s } of all) {
      for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+metrics)'/g)) {
        const names = m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]);
        const hit = names.filter((n) => ['diffRate', 'decompose'].includes(n));
        if (hit.length) bad.push(`${p}: ${hit.join(', ')}`);
      }
      s.split('\n').forEach((l, i) => { if (/ctot\[\d\]\s*-\s*\S*tot\[|\.x\s*-\s*s\.y/.test(l)) bad.push(`${p}:${i + 1}`); });
    }
    expect(bad).toEqual([]);
  });
});

// CSS01：クラス名は styles.css の中で1つの名前空間。別の部品が同じ名前を裸で（.名前 { … }）書くと、
// 後から書いた方が先の部品にも効いてしまう（#94 の売れ方の型の .shb が、シートの中身の .shb を横並びにした）
describe('CSS のクラス名がぶつからない（CSS01）', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('同じクラスを裸で2回以上書くのは、そのクラスを使う画面ファイルが1つのとき（同じ部品の後書き）だけ', () => {
    const at = new Map<string, number>();
    for (const m of css.matchAll(/([^{}]+)\{[^{}]*\}/g))
      for (const sel of m[1].split(',').map((x) => x.trim())) if (/^\.[\w-]+$/.test(sel)) at.set(sel.slice(1), (at.get(sel.slice(1)) ?? 0) + 1);
    const bad: string[] = [];
    for (const [c, n] of at) {
      if (n < 2) continue;
      const re = new RegExp(`className=[^>]*['"{ \`]${c}(?![\\w-])`);
      const users = all.filter(({ s }) => re.test(s)).map(({ p }) => p);
      if (users.length > 1) bad.push(`.${c}（${n}回・${users.join(', ')}）`);
    }
    expect(bad).toEqual([]);
  });
});
