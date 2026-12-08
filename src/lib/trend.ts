// 推移：何が伸びているか・何が下がってきているかを、週ごとに比べる。
//  ・単位は週（暦の7日）。選んだ期間の最後の日から7日ずつさかのぼる。7日ずつなので、曜日の並びはいつも同じ
//  ・データの最初の日より前にかかる週は入れない（日数の足りない週を、ほかの週と比べない）
//  ・比べるのは前の週（前年のデータは無いため。入ったら、前年の同じ週と比べる形を足せる）
//  ・前の週と比べるときは、両方の週に記録のある（店×曜日）だけを足して比べる。ある店のある日の記録が欠けているだけで、
//    増えた・減った（構成比が動いた）ように見えるのを防ぐ。欠けのある週は、記録のある数を出し、「続けて伸びている」もそこで止める
//  ・構成比は、全体が 0 以下の週・中にマイナス（返品などで差し引きマイナス）の項目がある週は「出せない」とする
//    （マイナスを 0 に置きかえて割ると、100% を超える割合が出てしまうため。売上の金額はそのまま出す）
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

/** まとまりの名前（最初の日〜最後の日。1日なら曜日つき） */
export function weekLabel(w: Week, short = false): string {
  const md = (n: number) => { const d = new Date(n * 86400000); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  if (w.from === w.to) return short ? md(w.from) : `${md(w.from)}(${'日月火水木金土'[new Date(w.from * 86400000).getUTCDay()]})`;
  return short ? md(w.from) : `${md(w.from)}〜${md(w.to)}`;
}

/**
 * 推移の並べ方。
 *  d：日別（選んだ期間の最後の日から1日ずつさかのぼる）
 *  s：同曜日別（選んだ区間と同じ曜日の区間を、1週ずつさかのぼる。選んだのが7日より短いときだけ）
 *  w：週別（最後の日から7日ずつさかのぼる。選んだのが7日以上のときだけ。7日ちょうどなら同曜日別と同じなので週別だけ）
 */
export type TrendMode = 'd' | 's' | 'w';
export const TREND_LABEL: Record<TrendMode, string> = { d: '日別', s: '同曜日別', w: '週別' };
/** 選んだ区間（暦の日。はじめ〜おわり）で意味のある並べ方。先頭が既定 */
export function trendModes(cal: string[]): TrendMode[] {
  if (!cal.length) return ['w', 'd'];
  const span = dayNo(cal[cal.length - 1]) - dayNo(cal[0]) + 1;
  return span < 7 ? ['s', 'd'] : ['w', 'd'];
}

/** 日別：最後の日（end）から1日ずつさかのぼる。データの最初の日より前は入れない。記録の無い日も枠として残す */
export function dayBlocks(dates: { ymd: string }[], end: number, max = 14): Week[] {
  if (!dates.length || !dates[end]) return [];
  const no = dates.map((d) => dayNo(d.ymd));
  const out: Week[] = [];
  for (let k = 0; k < max; k++) {
    const n = no[end] - k;
    if (n < no[0]) break;
    const i = no.indexOf(n);
    out.unshift({ dates: i >= 0 ? [i] : [], from: n, to: n });
  }
  return out;
}

/** 同曜日別：選んだ区間（cal。7日より短い）と同じ曜日の区間を、1週ずつさかのぼる。とびとびの日は、その日だけ */
export function sameDowBlocks(dates: { ymd: string }[], cal: string[], max = 8): Week[] {
  if (!dates.length || !cal.length) return [];
  const no = dates.map((d) => dayNo(d.ymd)), idx = new Map(no.map((n, i) => [n, i]));
  const days = cal.map(dayNo), a = days[0], b = days[days.length - 1];
  const out: Week[] = [];
  for (let k = 0; k < max; k++) {
    if (a - 7 * k < no[0]) break;
    const ds: number[] = [];
    for (const n of days) { const i = idx.get(n - 7 * k); if (i != null) ds.push(i); }
    out.unshift({ dates: ds, from: a - 7 * k, to: b - 7 * k });
  }
  return out;
}

export type Move = {
  cur: number; prev: number;
  /** 前の週との差（金額や数量そのまま） */ diff: number;
  /** 前の週との比（前の週が 0 以下なら null） */ rate: number | null;
  /** 同じ向きが何週続いているか（直近の動きから数える。伸び＝正、下がり＝負、動きなし＝0） */ streak: number;
};

/**
 * 週ごとの値（古い順）から、直近の週の動きを出す。2週に満たなければ null。
 *  ok：その週を、ほかの週と比べてよいか（記録の欠けた週・構成比を出せない週は false）。続いた週の数は、false の週で止める
 *  pair：直近の週と前の週を、そろう分だけで足した値 [前の週, 直近の週]。渡せば、差と比はこれで出す
 */
export function moveOf(w: number[], ok?: boolean[], pair?: [number, number]): Move | null {
  const n = w.length;
  if (n < 2) return null;
  const [prev, cur] = pair ?? [w[n - 2], w[n - 1]], diff = cur - prev;
  const sign = Math.sign(diff), good = (i: number) => !ok || ok[i];
  let streak = sign;
  if (sign && good(n - 1) && good(n - 2)) for (let i = n - 2; i > 0 && good(i - 1) && Math.sign(w[i] - w[i - 1]) === sign; i--) streak += sign;
  return { cur, prev, diff, rate: prev > 0 ? cur / prev - 1 : null, streak };
}

/**
 * 構成比（その週の全体に占める割合）の並び。割合として読めない週は null：
 * 全体が 0 以下の週と、bad の週（中にマイナスの項目がある週）。マイナスを 0 に置きかえて割ることはしない。
 * 全体が増えた・減った分は割合に出ないので、年末のように全体が膨らむ週でも「中で何が伸びたか」を比べられる
 */
export const shareOf = (kid: number[], tot: number[], bad?: boolean[]): (number | null)[] =>
  kid.map((x, i) => (tot[i] > 0 && !bad?.[i] && x >= 0 ? x / tot[i] : null));

/** 項目と、その1つ下の階層ごとの、店・日ごとの合計（週に入る日すべて。時間帯・店・条件は今の範囲のまま） */
export function trendSql(ds: Dataset, sc: Scope, weeks: Week[], c: Cond): string {
  const w = ['d IN ' + inList(weeks.flatMap((x) => x.dates)), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(sc.node), ...condWhere(ds, c, sc.node)];
  return `SELECT ${LCOL[kidLevel(sc.node)]} AS k, d AS x, store AS s, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3`;
}

/** 記録のある（店・日）。項目や時間帯では絞らない（その店のその日の記録が、取り込んだデータにあるか） */
export function haveSql(sc: Scope, weeks: Week[]): string {
  return `SELECT DISTINCT d AS x, store AS s FROM facts WHERE ${['d IN ' + inList(weeks.flatMap((x) => x.dates)), ...storeW(sc.store)].join(' AND ')}`;
}

/** 前の週と、そろう分だけで比べたもの */
export type Pair = {
  /** 両方の週に記録のある（店×曜日）の数 */ n: number;
  /** そのうちの曜日の数（＝そろう分の、記録のある日の数。1日平均の分母） */ days: number;
  /** 全体 [前の週, その週] */ tot: [number, number];
  /** 項目ごと [前の週, その週] */ kid: (id: number) => [number, number];
  /** そろう分の中に、マイナスの項目がある（＝構成比を出せない） */ neg: boolean;
};

export type Trend = {
  /** 週ごとの合計（記録のある分すべて）。全体と、1つ下の階層ごと */ tot: number[]; kids: Map<number, number[]>;
  /** 週ごとの、記録のある（店×曜日）の数・あるはずの数。full＝どれかの週に記録のある店×曜日の数 */ have: number[]; exp: number[]; full: number;
  /** 欠けの無い週か */ ok: boolean[];
  /** 中にマイナスの項目がある週（＝構成比を出せない週） */ neg: boolean[];
  /** i 番目の週と、その前の週を、そろう分だけで比べる。i が 0 なら null */ pair: (i: number) => Pair | null;
};

/**
 * 問い合わせの結果を、週ごとに足す（mi：0＝数量、1＝金額）。
 * rows＝trendSql の結果、have＝haveSql の結果、dates＝取り込んだ日の並び（曜日をそろえるのに使う）
 * expect＝取り込んだ期間に入る店×日（lib/coverage.ts。{ x: 日, s: 店 }）。渡せば、週ごとに「あるはずの数」をこれで数える。
 *   渡さなければ、どれかの週に記録のある店×曜日を「あるはず」とみなす（毎週同じ曜日が欠けていると、欠けに気づけない。レビュー R07）
 */
export function shapeTrend(rows: Record<string, unknown>[], have: Record<string, unknown>[], weeks: Week[], dates: { ymd: string }[], mi: number, expect?: Record<string, unknown>[]): Trend {
  const W = weeks.length;
  // 日 → [何番目の週, 週の中の何日目（0〜6。7日ずつなので、同じ番号は同じ曜日）]
  const at = new Map<number, [number, number]>();
  weeks.forEach((w, i) => w.dates.forEach((d) => at.set(d, [i, dayNo(dates[d].ymd) - w.from])));
  const sid = new Map<number, number>();
  for (const r of [...have, ...(expect ?? [])]) { const s = Number(r.s); if (at.has(Number(r.x)) && !sid.has(s)) sid.set(s, sid.size); }
  const C = Math.max(1, sid.size) * 7; // マス＝店×曜日
  const cell = (r: Record<string, unknown>): [number, number] | null => {
    const a = at.get(Number(r.x)), s = sid.get(Number(r.s));
    return a && s != null ? [a[0], s * 7 + a[1]] : null;
  };
  const has = new Uint8Array(W * C);
  for (const r of have) { const c = cell(r); if (c) has[c[0] * C + c[1]] = 1; }
  const any = new Uint8Array(C);
  for (let i = 0; i < W; i++) for (let c = 0; c < C; c++) if (has[i * C + c]) any[c] = 1;
  const full = any.reduce((a, x) => a + x, 0);
  const haveN = weeks.map((_, i) => { let n = 0; for (let c = 0; c < C; c++) n += has[i * C + c]; return n; });
  // 週ごとの「あるはずの数」
  let expN: number[];
  if (expect) {
    const ex = new Uint8Array(W * C);
    for (const r of expect) { const c = cell(r); if (c) ex[c[0] * C + c[1]] = 1; }
    for (let k = 0; k < W * C; k++) if (has[k]) ex[k] = 1;
    expN = weeks.map((_, i) => { let n = 0; for (let c = 0; c < C; c++) n += ex[i * C + c]; return n; });
  } else expN = weeks.map(() => full);

  const tot = weeks.map(() => 0), kids = new Map<number, number[]>();
  const cells = new Map<number, Float64Array>();
  for (const r of rows) {
    const c = cell(r);
    if (!c) continue;
    const v = Number(mi ? r.a : r.q) || 0, k = Number(r.k);
    tot[c[0]] += v;
    let a = kids.get(k), g = cells.get(k);
    if (!a || !g) { kids.set(k, (a = weeks.map(() => 0))); cells.set(k, (g = new Float64Array(W * C))); }
    a[c[0]] += v; g[c[0] * C + c[1]] += v;
  }
  const neg = weeks.map((_, i) => { for (const a of kids.values()) if (a[i] < 0) return true; return false; });
  const pair = (i: number): Pair | null => {
    if (i < 1 || i >= W) return null;
    const both: number[] = [];
    for (let c = 0; c < C; c++) if (has[(i - 1) * C + c] && has[i * C + c]) both.push(c);
    const sum = (g: Float64Array): [number, number] => { let p = 0, q = 0; for (const c of both) { p += g[(i - 1) * C + c]; q += g[i * C + c]; } return [p, q]; };
    const t: [number, number] = [0, 0];
    let ng = false;
    for (const g of cells.values()) { const [p, q] = sum(g); t[0] += p; t[1] += q; if (p < 0 || q < 0) ng = true; }
    return { n: both.length, days: new Set(both.map((c) => c % 7)).size, tot: t, kid: (id) => { const g = cells.get(id); return g ? sum(g) : [0, 0]; }, neg: ng };
  };
  return { tot, kids, have: haveN, exp: expN, full, ok: haveN.map((n, i) => n === expN[i]), neg, pair };
}

/** 推移の時間帯：まとまりに入る日の、時台ごとの数量・金額（項目・店・時間帯・条件は推移のグラフと同じ） */
export function trendHoursSql(ds: Dataset, sc: Scope, weeks: Week[], c: Cond): string {
  const w = ['d IN ' + inList(weeks.flatMap((x) => x.dates)), 'h IN ' + inList(sc.hours), ...storeW(sc.store), ...nodeWhere(sc.node), ...condWhere(ds, c, sc.node)];
  return `SELECT d, h, sum(q)::DOUBLE AS q, sum(a)::DOUBLE AS a FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2`;
}
/** 推移の時間帯：店×日ごとの最後に売れた時台（時間帯で絞らない。最後に売れた時刻は一日の終わりまで見る） */
export function trendLastSql(ds: Dataset, sc: Scope, weeks: Week[], c: Cond, sd: number): string {
  const w = ['d IN ' + inList(weeks.flatMap((x) => x.dates)), ...storeW(sc.store), ...nodeWhere(sc.node), ...condWhere(ds, c, sc.node)];
  return `SELECT store * ${sd} + d AS sd, max(h) FILTER (WHERE q > 0) AS h FROM (SELECT store, d, h, sum(q) AS q FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3) GROUP BY 1`;
}
