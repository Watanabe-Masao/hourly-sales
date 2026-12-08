// 濃淡の行を選ぶと、その下に、その中の内訳（1つ下の階層）を同じ形・同じ時台の並びで出す。
// 内訳の行を選ぶと、さらにその下へ（部門 → ライン → クラス → 商品 のドリルダウン）。商品まで来たら、それより下は無い
import { useState } from 'react';
import { useSql } from '../../data/useSql';
import { useApp, LV } from '../../state/store';
import type { Cond } from '../../lib/cond';
import { byKid, kidLevel, nodeHoursSql, nodeName, type Node, type Row, type Scope } from '../../lib/scope';
import { HeatRows } from './GraphB';
import { discAmt, rateOf } from '../../lib/disc';
import { sumAt } from '../../lib/scope';
import { dash, pct, reachAt, shareBy } from '../../lib/metrics';
import type { Cell } from '../../lib/agg';

const MAX = 15;

/** 半分に届く時台の名前 */
export function halfOf(vals: number[], hours: number[]): string {
  const k = reachAt(vals, 0.5);
  return k != null ? `${hours[k] >= 24 ? '翌' + (hours[k] - 24) : hours[k]}時台` : vals.some((z) => z < 0) ? '対象外' : '—';
}

/** 値引の行：濃さ＝その時台の値引の額、右＝値引率、なぞると その時台の値引率・値引・売上 */
export function discRow(x: { id: number; name: string; H: Cell[] }, amount: (a: number) => string, sub?: string, /** 率を出す時台（無ければ全部） */ idx?: number[]) {
  const all = sumAt(x.H, idx ?? x.H.map((_, i) => i));
  return {
    id: x.id, name: x.name, sub, vals: x.H.map(discAmt), q: x.H.map((z) => z[0]), a: x.H.map((z) => z[1]), half: rateOf(all, true),
    say: (k: number) => <>値引率 <b>{rateOf(x.H[k])}</b>・値引 {amount(discAmt(x.H[k]))}（売上 {amount(x.H[k][1])}）</>,
  };
}

export function HeatDrill({ node, sc, cond, mi, amount, depth = 1, disc }: {
  node: Node; sc: Scope; cond: Cond; /** 0＝数量、1＝金額 */ mi: number; amount: (a: number) => string; depth?: number;
  /** 値引で見る（濃さ＝値引の額、並び＝値引の多い順、右＝値引率） */ disc?: boolean;
}) {
  const ds = useApp((s) => s.ds)!;
  const q = useSql([nodeHoursSql(ds, node, sc, cond)], ([r]) => byKid(ds, r as unknown as Row[], 'h'));
  const [sel, setSel] = useState<number | null>(null);
  const CL = kidLevel(node);
  if (q.error) return <p className="err gbhl">集計できませんでした：{q.error}</p>;
  if (!q.data) return <p className="mut gbhl">集計中…</p>;
  const kids = [...q.data.entries()].flatMap(([id, H]) => {
    const v = disc ? H.reduce((a, z) => a + discAmt(z), 0) : H.reduce((a, z) => a + z[mi], 0);
    // 差し引き 0 でも、時台に売上（または返品）があれば残す（正負が打ち消し合った項目を消さない）
    return (v !== 0 || H.some((z) => z[mi] !== 0 || z[0] !== 0)) && ds.levels[CL][id] ? [{ id, name: ds.levels[CL][id][0], H, v }] : [];
  }).sort((a, b) => b.v - a.v);
  if (!kids.length) return <p className="mut gbhl">{disc ? 'この中に値引はありません' : 'この中に売上がありません'}</p>;
  const tot = kids.reduce((a, x) => a + x.v, 0), neg = kids.some((x) => x.v < 0);
  const pc = (v: number) => dash(shareBy(v, tot, !neg), () => pct(shareBy(v, tot, !neg)));
  const sub = (v: number) => (disc ? `値引 ${amount(v)}・この中の${pc(v)}` : `${mi === 1 ? amount(v) : Math.round(v).toLocaleString() + '点'}・${pc(v)}`);
  return (
    <div className={'gbhx d' + Math.min(depth, 3)}>
      <HeatRows head={false} marks={!disc} hours={ds.hours} hl={sel} onPick={(id) => setSel(sel === id ? null : id)} amount={amount}
        idle={`${nodeName(ds, node)}の中・${LV[CL]} ${kids.length}件${kids.length > MAX ? `（多い順に${MAX}件）` : ''}`}
        rows={kids.slice(0, MAX).map((x) => { if (disc) return discRow(x, amount, sub(x.v)); const a = x.H.map((z) => z[mi]); return { id: x.id, name: x.name, sub: sub(x.v), vals: a, q: x.H.map((z) => z[0]), a: x.H.map((z) => z[1]), half: halfOf(a, ds.hours) }; })}
        expand={CL < 3 ? (id) => <HeatDrill node={[CL, id]} sc={sc} cond={cond} mi={mi} amount={amount} depth={depth + 1} disc={disc} /> : undefined} />
    </div>
  );
}
