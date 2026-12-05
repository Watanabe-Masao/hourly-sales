// SQL を組み立てる小さな部品と、除外の書き方。集計の SQL はここの部品を使う（書き方を 1 か所に）
//  ・値はすべて数値なので、| 0 で整数にしてから埋め込む
//  ・除外（v.ex）は "階層:番号" の文字列で保存している。読み書きは exNode / exKey だけを通す

/** 階層ごとの列名（0=部門 … 3=商品） */
export const LCOL = ['dept', 'line', 'cls', 'item'] as const;

/** (1,2,3)。空なら当たらない (-1) */
export const inList = (xs: number[]) => `(${xs.map((x) => x | 0).join(',') || -1})`;
export const datesW = (dates: number[]) => `d IN ${inList(dates)}`;
export const storeW = (s: number): string[] => (s >= 0 ? [`store = ${s | 0}`] : []);
export const SUMS = 'sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a, sum(disc)::DOUBLE AS disc, sum(disc_ex)::DOUBLE AS dx';

/** 除外の保存形 "階層:番号" ⇔ [階層, 番号] */
export const exKey = (l: number, id: number) => `${l}:${id}`;
export function exNode(e: string): [number, number] {
  const [l, id] = e.split(':').map(Number);
  return [l, id];
}
