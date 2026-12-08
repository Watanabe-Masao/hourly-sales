// 商品の ABC：金額の大きい順に足して、売上の8割までが A、95%までが B、残りが C。
// 分けるのは、差し引きの売上がプラスの商品だけ（0円以下の商品は「対象外」として数だけ出す。lib/net.ts の決まりで、割合を作る項目にマイナスを入れない）。
// 同じ金額の商品は、番号の小さい順に並べる（並びを毎回同じにする）
export type Abc = 'A' | 'B' | 'C';

export function abcOf(items: { id: number; v: number }[]): { cls: Map<number, Abc>; cum: number[]; nA: number; nB: number; N: number; out: number } {
  const v = items.filter((x) => x.v > 0).sort((a, b) => b.v - a.v || a.id - b.id);
  const T = v.reduce((a, b) => a + b.v, 0) || 1;
  let s = 0;
  const cum = v.map((x) => (s += x.v) / T);
  const nA = cum.findIndex((c) => c >= 0.8) + 1, nB = cum.findIndex((c) => c >= 0.95) + 1;
  const cls = new Map<number, Abc>();
  v.forEach((x, i) => cls.set(x.id, i < nA ? 'A' : i < nB ? 'B' : 'C'));
  return { cls, cum, nA, nB, N: v.length, out: items.length - v.length };
}

/** ABC の絞り込みが効いているか（表・帯・見出しで同じ判定を使う） */
export const abcActive = (v: { abc: Abc | null }, level: number) => v.abc != null && level === 3;
