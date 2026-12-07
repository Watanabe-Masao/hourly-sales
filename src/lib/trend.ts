// 推移（B）：何が伸びているか・何が下がってきているかを、週ごとに比べる。
//  ・単位は週（暦の7日）。選んだ期間の最後の日から7日ずつさかのぼる。7日ずつなので、曜日の並びはいつも同じ
//  ・データの最初の日より前にかかる週は入れない（日数の足りない週を、ほかの週と比べない）
//  ・比べるのは前の週（前年のデータは無いため。入ったら、前年の同じ週と比べる形を足せる）
import type { Dataset } from '../data/importer';
import type { Cond } from './cond';
import { condWhere, kidLevel, nodeWhere, type Scope } from './scope';
import { LCOL, SUMS, inList, storeW } from './sql';

const dayNo = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86400000;

export type Week = { /** この週に入る日の番号（データにある日だけ） */ dates: number[]; /** 週の最初と最後の暦の日（何日目か） */ from: number; to: number };

/** 週のまとまりを古い順に。end＝最後の日の番号 */
export function weekBlocks(dates: { ymd: string }[], end: number, max = 8): Week[] {
  if (!dates.length || !dates[end]) return [];
  const no = dates.map((d) => dayNo(d.ymd));
  const first = no[0], last = no[end];
  const out: Week[] = [];
  for (let k = 0; k < max; k++) {
    const to = last - 7 * k, from = to - 6;
    if (from < first) break;
    const ds: number[] = [];
    no.forEach((n, i) => { if (n >= from && n <= to) ds.push(i); });
    out.unshift({ dates: ds, from, to });
  }
  return out;
}

/** 週の名前（最初の日〜最後の日） */
export function weekLabel(w: Week, short = false): string {
  const md = (n: number) => { const d = new Date(n * 86400000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  return short ? md(w.from) : `${md(w.from)}〜${md(w.to)}`;
}

export type Move = {
  cur: number; prev: number;
  /** 前の週との差（金額や数量そのまま） */ diff: number;
  /** 前の週との比（前の週が 0 なら null） */ rate: number | null;
  /** 同じ向きが何週続いているか（直近の動きから数える。伸び＝正、下がり＝負、動きなし＝0） */ streak: number;
};

/** 週ごとの値（古い順）から、直近の週の動きを出す。2週に満たなければ null */
export function moveOf(w: number[]): Move | null {
  const n = w.length;
  if (n < 2) return null;
  const cur = w[n - 1], prev = w[n - 2], diff = cur - prev;
  const sign = Math.sign(diff);
  let streak = 0;
  if (sign) for (let i = n - 1; i > 0 && Math.sign(w[i] - w[i - 1]) === sign; i--) streak += sign;
  return { cur, prev, diff, rate: prev > 0 ? cur / prev - 1 : null, streak };
}

/**
 * 構成比（その週の全体に占める割合）の並び。全体が 0 の週は 0。
 * 全体が増えた・減った分は割合に出ないので、年末のように全体が膨らむ週でも「中で何が伸びたか」を比べられる
 */
export const shareOf = (kid: number[], tot: number[]): number[] => kid.map((x, i) => (tot[i] > 0 ? Math.max(0, x) / tot[i] : 0));

/** 項目と、その1つ下の階層ごとの、日ごとの合計（週に入る日すべて。時間帯・店・条件は今の範囲のまま） */
export function trendSql(ds: Dataset, sc: Scope, weeks: Week[], c: Cond): string {
  const w = ['d IN ' + inList(weeks.flatMap((x) => x.dates)), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(sc.node), ...condWhere(ds, c, sc.node)];
  return `SELECT ${LCOL[kidLevel(sc.node)]} AS k, d AS x, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}

/** 問い合わせの結果を、週ごとに足す。tot＝全体、kids＝1つ下の階層ごと（mi：0＝数量、1＝金額） */
export function shapeTrend(rows: Record<string, unknown>[], weeks: Week[], mi: number): { tot: number[]; kids: Map<number, number[]> } {
  const wk = new Map<number, number>();
  weeks.forEach((w, i) => w.dates.forEach((d) => wk.set(d, i)));
  const tot = weeks.map(() => 0), kids = new Map<number, number[]>();
  for (const r of rows) {
    const i = wk.get(Number(r.x));
    if (i == null) continue;
    const v = Number(mi ? r.a : r.q) || 0, k = Number(r.k);
    tot[i] += v;
    let a = kids.get(k);
    if (!a) kids.set(k, (a = weeks.map(() => 0)));
    a[i] += v;
  }
  return { tot, kids };
}
