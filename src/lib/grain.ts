// 並べ方（集計の粒度）：日・週・月（品質基準 v2.0 CA04）。
// 決まり：週は月曜はじまり。期間の端で7日（月なら暦の日数）に満たない週・月は「一部」と印を付ける（長さの違うまとまりを、同じ重さで並べない）。
// 日の番号の並びを、まとまりごとに分けるだけ。値は呼ぶ側が、まとまりの日の値を足す（足せる指標だけ）
import type { Dataset } from '../data/importer';

export type Grain = 'd' | 'w' | 'm';
export const GRAIN_LABEL: Record<Grain, string> = { d: '日ごと', w: '週ごと', m: '月ごと' };
export type Bucket = { key: string; label: string; dates: number[]; /** 暦の日数に足りない（期間の端・記録のない日） */ partial: boolean; /** 暦の日数（週は7、月はその月の日数） */ span: number };

const md = (ymd: string) => `${+ymd.slice(5, 7)}/${+ymd.slice(8, 10)}`;
/** 月曜の日付（YYYY-MM-DD） */
function monday(ymd: string): string {
  const t = new Date(ymd + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
const addDays = (ymd: string, n: number) => { const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

export function buckets(ds: Dataset, dates: number[], g: Grain): Bucket[] {
  const d = [...new Set(dates)].sort((a, b) => a - b);
  if (g === 'd') return d.map((i) => ({ key: String(i), label: ds.dates[i].label, dates: [i], partial: false, span: 1 }));
  const m = new Map<string, number[]>();
  for (const i of d) { const y = ds.dates[i].ymd, k = g === 'w' ? monday(y) : y.slice(0, 7); m.set(k, [...(m.get(k) ?? []), i]); }
  return [...m.entries()].map(([k, ds2]) => {
    if (g === 'w') return { key: k, label: `${md(k)}〜${md(addDays(k, 6))}`, dates: ds2, partial: ds2.length < 7, span: 7 };
    const days = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)).getUTCDate();
    return { key: k, label: `${+k.slice(5, 7)}月`, dates: ds2, partial: ds2.length < days, span: days };
  });
}
