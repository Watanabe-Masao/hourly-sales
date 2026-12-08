// 表の集計：SQL を組み立て、結果を表の形にする
import { unitPrice } from './net';
import { discRate as mDiscRate, diffRate, no, ok, type M, type Why } from './metrics';
import type { Dataset } from '../data/importer';
import { rowLevel, type View } from '../state/store';
import { LCOL, datesW, exNode, SUMS, inList } from './sql';
import { SD } from './compare';
import { selWhere } from './cond';
import { trendBlocks } from './period';
import { selLabel, selOfView, selRange, selShift, selSub, type DateSelection } from './datesel';
import { dateCols } from './grain';
import { dayState, recDays } from './coverage';

/** [数量, 金額, 値引(税込・マイナス), 値引(税抜・マイナス)] */
/** [数量, 金額, 値引(税込), 値引(税抜)]。指標が最終販売のときだけ、l＝最終販売の時台 */
export type Cell = [number, number, number, number] & { l?: number; /** 最終販売の要約（lib/lastsale.ts） */ ls?: import('./lastsale').LastStat };
export const zero = (): Cell => [0, 0, 0, 0];
export const addTo = (a: Cell, b: Cell) => { a[0] += b[0]; a[1] += b[1]; a[2] += b[2]; a[3] += b[3]; return a; };

/** 値引率＝税抜の値引 ÷（売上＋税抜の値引） */
/**
 * 値引率＝値引（税抜）÷（売上＋値引）。出せないときは null：
 *  ・売上も値引も無い
 *  ・差し引きの売上がマイナス（返品など）、または値引がマイナス（値引の取り消し）。割合として読めない
 *    （売上 −50円・値引 100円 を、そのまま割ると 200% になってしまう）。金額はそのまま出し、率だけ出さない
 */
export const discRate = (c: Cell): number | null => mDiscRate(c).v; // 正本は metrics.ts
export function metricVal(c: Cell, m: View['metric']): number | null {
  if (m === 'q') return c[0];
  if (m === 'a') return c[1];
  if (m === 'd') return -c[2];
  if (m === 'l') return c.l ?? null;
  // 単価：lib/net.ts の unitPrice（表・グラフ・プレビューで同じ決まり）
  return unitPrice(c[0], c[1]);
}

export const hourIn = (v: View, h: number) => v.h1 == null || v.h2 == null || (h >= v.h1 && h <= v.h2);
export const colKeyOf = (v: View) => (v.axis === 'date' ? 'd' : v.axis === 'hour' ? 'h' : 'store');
/** 列の式。推移は、日をまとまり（何まとまり前か）に読み替える */
export function colExpr(ds: Dataset, v: View): string {
  // 日別で週・月にまとめるとき：日を枠の番号に読み替える（lib/grain.ts の dateCols。表・並べる行・最終販売で同じ読み替え）
  const dc = dateCols(ds, v);
  // 取り込んだ日が1日も無い枠は WHEN を作らない。1つも無ければ CASE を作らず -1（全日未取込の期間でも SQL が成り立つ。UI77-04）
  const caseOf = (ws: string[]) => (ws.length ? `CASE ${ws.join(' ')} ELSE -1 END` : '-1');
  if (dc) return caseOf(dc.bs.flatMap((b, k) => (b.dates.length ? [`WHEN d IN ${inList(b.dates)} THEN ${k}`] : [])));
  if (v.axis !== 'trend') return colKeyOf(v);
  return caseOf(trendBlocks(ds, v).flatMap((b) => (b.dates.length ? [`WHEN d IN ${inList(b.dates)} THEN ${b.k | 0}`] : [])));
}

/** 集計から外す項目が、この項目自身かその上の階層にあるか（'own'＝自分を外した、'anc'＝上の階層ごと外れている） */
export function exState(ds: Dataset, ex: string[], l: number, id: number): 'own' | 'anc' | null {
  let st: 'own' | 'anc' | null = null;
  for (const e of ex) {
    const [el, eid] = exNode(e);
    if (el > l) continue;
    let x = id;
    for (let k = l; k > el; k--) x = ds.levels[k][x][1];
    if (x !== eid) continue;
    if (el === l) return 'own';
    st = 'anc';
  }
  return st;
}

/**
 * 効く除外：開いている階層（path）自身とその上の階層の除外は無視する。
 * 「開いている項目とその上の除外は無視する」はどの集計でも同じ（表・パネル・プレビュー・売り切れ）。
 */
export function effectiveEx(ds: Dataset, v: View): string[] {
  if (!v.path.length) return v.ex;
  const l = v.path.length - 1, id = v.path[l];
  return v.ex.filter((e) => {
    const [el, eid] = exNode(e);
    if (el > l) return true;
    let x = id;
    for (let k = l; k > el; k--) x = ds.levels[k][x][1];
    return x !== eid;
  });
}
/** 開いている階層が外した項目の中か */
export const pathExcluded = (ds: Dataset, v: View) => effectiveEx(ds, v).length !== v.ex.length;

/** 外した項目に当たる行の印（1＝外した中身） */
export function exFlag(ex: string[]): string {
  const c = ex.map((e) => { const [l, id] = exNode(e); return LCOL[l] ? `${LCOL[l]} = ${id | 0}` : ''; }).filter(Boolean);
  return c.length ? `(${c.join(' OR ')})` : 'FALSE';
}

/** 表の集計の条件（期間・店・開いている階層・絞り込み・時間帯）。最終販売の集計も同じ条件で取る */
export function tableWhere(ds: Dataset, v: View, sd?: number[]): string[] {
  const w: string[] = [];
  w.push(sd ? `(store * ${SD} + d) IN ${inList(sd)}` : datesW(v.axis === 'trend' ? trendBlocks(ds, v).flatMap((b) => b.dates) : selOfView(ds, v).dates));
  if (v.store >= 0) w.push(`store = ${v.store | 0}`);
  if (v.path.length) w.push(`${LCOL[v.path.length - 1]} = ${v.path[v.path.length - 1] | 0}`);
  w.push(...selWhere(v.sel));
  // 時間帯の絞り込み。列が時間帯のときは全時間を出して、範囲の外は薄く表示する
  if (v.axis !== 'hour' && v.h1 != null && v.h2 != null) w.push(`h BETWEEN ${v.h1 | 0} AND ${v.h2 | 0}`);
  return w;
}

/**
 * 今の表に必要な行を取る SQL（値はすべて数値なのでそのまま埋め込む）。外した項目も行には出すので、印 x をつけて取る。
 * sd を渡すと、期間の代わりにその店・日の組（店×SD＋日）だけを集計する（比べるとき）
 */
export function tableSql(ds: Dataset, v: View, sd?: number[]): string {
  const rl = rowLevel(v);
  const w = tableWhere(ds, v, sd);
  return `SELECT ${LCOL[rl]} AS id, ${sd ? 'd' : colExpr(ds, v)} AS k, ${exFlag(effectiveEx(ds, v))} AS x, ${SUMS}
    FROM facts WHERE ${w.join(' AND ')} GROUP BY 1, 2, 3`;
}

/**
 * 比べるための集計（前日・前週と比べる）。行ごとの合計と全体だけを返す（列には分けない）。
 * 表の列の並べ方（日別・時間帯・店舗・推移）に左右されないよう、表の SQL とは別に持つ：
 *  ・列が時間帯のとき、表の SQL は全時間を取って範囲の外を薄く出すが、比べるときは時間帯の範囲だけを足す
 *  ・sd（店×SD＋日）の組だけを集計する。日の番号を、列のキー（時間帯・まとまり）として読まない
 * 外した項目は入れない（表の合計と同じ）
 */
export function compareSql(ds: Dataset, v: View, sd: number[]): string {
  const w = tableWhere(ds, v, sd);
  if (v.axis === 'hour' && v.h1 != null && v.h2 != null) w.push(`h BETWEEN ${v.h1 | 0} AND ${v.h2 | 0}`);
  return `SELECT ${LCOL[rowLevel(v)]} AS id, ${SUMS} FROM facts WHERE ${w.join(' AND ')} AND NOT ${exFlag(effectiveEx(ds, v))} GROUP BY 1`;
}
export function shapeCompare(res: { id: unknown; q: number; a: number; disc: number; dx: number }[]): { rows: Map<number, Cell>; tot: Cell } {
  const rows = new Map<number, Cell>(), tot = zero();
  for (const r of res) { const c: Cell = [Number(r.q), Number(r.a), Number(r.disc), Number(r.dx)]; rows.set(Number(r.id), addTo(rows.get(Number(r.id)) || zero(), c)); addTo(tot, c); }
  return { rows, tot };
}

export type TableRow = { id: number; t: Cell; c: Map<number, Cell>; ex: 'own' | 'anc' | null };
/** colLabels：列の名前。集計した時の指定で作り、結果と一組で持つ（並べ方を変えた直後に、前の数字へ新しい見出しが付かないように。UI73-02） */
export type TableData = { level: number; rows: TableRow[]; tot: Cell; totCol: Map<number, Cell>; colKeys: number[]; colLabels?: Map<number, string>; /** 集計した時の指定（列の番号・見出し・開く範囲は、この指定で読む） */ view?: View;
  /** 1日平均の分母：列ごと・合計の、記録のある日の数（coverage.ts の recDays） */ den?: Map<number, number>; denTot?: number };
type Res = { id: number; k: number; x?: boolean | number; q: number; a: number; disc: number; dx: number };

/**
 * SQL の結果を、行ごと・列ごとの合計にまとめる。
 * 外した行は自分の値をそのまま見せる（薄く・取り消し線）が、合計には入れない。
 * 中身の一部を外した行は、外した分を引いた値にする。
 */
export function shapeTable(ds: Dataset, v: View, res: Res[]): TableData {
  const rl = rowLevel(v);
  const ex = effectiveEx(ds, v);
  const rows = new Map<number, TableRow>();
  const tot = zero(), totCol = new Map<number, Cell>();
  for (const r of res) {
    const id = Number(r.id), k = Number(r.k), xr = !!r.x;
    const cell: Cell = [r.q, r.a, r.disc, r.dx];
    let row = rows.get(id);
    if (!row) rows.set(id, (row = { id, t: zero(), c: new Map(), ex: ex.length ? exState(ds, ex, rl, id) : null }));
    // 合計の列：時間帯の列は時間帯の範囲だけ、推移の列は今の期間（0）だけ
    const inRange = v.axis === 'hour' ? hourIn(v, k) : v.axis === 'trend' ? k === 0 : true;
    if (!xr || row.ex) {
      row.c.set(k, addTo(row.c.get(k) || zero(), cell));
      if (inRange) addTo(row.t, cell);
    }
    if (xr) continue;
    if (inRange) addTo(tot, cell);
    totCol.set(k, addTo(totCol.get(k) || zero(), cell));
  }
  let colKeys: number[];
  if (v.axis === 'date') colKeys = dateCols(ds, v)?.keys ?? selOfView(ds, v).dates;
  else if (v.axis === 'hour') colKeys = ds.hours.slice();
  else if (v.axis === 'trend') colKeys = trendBlocks(ds, v).map((b) => b.k);
  else colKeys = ds.stores.map((_, i) => i).filter((i) => v.store < 0 || i === v.store);
  // 1日平均の分母（記録のある日）。列ごとに、その列の店・日で数える。合計の列は、表の合計に入る店・日で数える
  const vsel = selOfView(ds, v);
  const days = v.axis === 'trend' ? trendBlocks(ds, v).find((b) => b.k === 0)?.dates ?? [] : vsel.dates;
  const colDays = (k: number): [number, number[]] => (v.axis === 'store' ? [k, days] : v.axis === 'date' || v.axis === 'trend' ? [v.store, colDatesOf(ds, v, k, vsel)] : [v.store, days]);
  const den = new Map(colKeys.map((k) => { const [st, dd] = colDays(k); return [k, recDays(ds, st, dd)]; }));
  return { level: rl, rows: [...rows.values()].filter((r) => r.ex || r.t[0] || r.t[1] || r.t[2]), tot, totCol, colKeys, colLabels: new Map(colKeys.map((k) => [k, colLabelOf(ds, v, k)])), view: v, den, denTot: recDays(ds, v.store, days) };
}

/** 並べ替え（降順→昇順→解除） */
/** 並べ替え。sk='chg' は比べる期間との差（base：行ごとの比べる期間の合計） */
export function sortRows(ds: Dataset, v: View, rows: TableRow[], base?: Map<number, Cell> | null, cur?: Map<number, Cell> | null): TableRow[] {
  const out = rows.slice();
  const lv = ds.levels[rowLevel(v)];
  const dir = v.sd === 'a' ? 1 : -1;
  if (v.sk === 'name') return out.sort((a, b) => dir * lv[a.id][0].localeCompare(lv[b.id][0], 'ja'));
  const k = v.sk.startsWith('c:') ? +v.sk.slice(2) : null;
  // 差での並べ替えも、差の列と同じ cmpVal（相手の側に記録があれば、売れていない行は 0）
  const chg = (r: TableRow) => (r.ex || base == null ? null : cmpVal(cur ? cur.get(r.id) : r.t, base.get(r.id), v.metric).diff.v);
  if (v.sk === 'chg') return out.sort((a, b) => { const x = chg(a), y = chg(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return dir * (x - y); });
  const val = (r: TableRow) => { const c = k == null ? r.t : r.c.get(k); const x = c ? metricVal(c, v.metric) : null; return x == null || !Number.isFinite(x) ? null : x; };
  return out.sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return dir * (x - y); });
}

/**
 * 比べた値の正本（今・相手・差・増減率）。表のマス・差の列・差での並べ替え・項目の行・グラフ・要約が、みなこれを使う（画面で差や率を計算し直さない）。
 * a・b：今・相手の側の値（すでに選んだ尺度にしたもの）。null＝その側に記録のある店×日が無い（記録なし）。
 * undefined＝その側に記録はあるが、この行は売れていない（販売ゼロ。0 として差を出す。両方の側に同じ決まり。UI71c-02・T76-07）
 */
export type CmpVal = { cur: M; base: M; diff: M; rate: M };
export function cmpVal(a: Cell | null | undefined, b: Cell | null | undefined, m: View['metric']): CmpVal {
  // 算出できない理由を落とさない（単価は数量が 0 以下なら zero-den、最終販売が無ければ empty。UI77-08）
  const side = (c: Cell | null | undefined): M => { if (c === null) return no('empty'); const x = metricVal(c ?? zero(), m); return x == null ? no(m === 'p' ? 'zero-den' : 'empty') : ok(x); };
  const cur = side(a), base = side(b);
  if (cur.v == null || base.v == null) { const why = (cur.v == null ? cur.why : base.why) as Why; return { cur, base, diff: no(why), rate: no(why) }; }
  return { cur, base, diff: ok(cur.v - base.v), rate: diffRate(cur.v, base.v) };
}
/** 数値どうし（グラフの枠・時台など、すでに尺度をかけた値）の 今・相手・差・増減率。null＝記録なし。cmpVal と同じ決まり */
export function numVal(x: number | null, y: number | null): CmpVal {
  const cur: M = x == null ? no('empty') : ok(x), base: M = y == null ? no('empty') : ok(y);
  return x == null || y == null ? { cur, base, diff: no('empty'), rate: no('empty') } : { cur, base, diff: ok(x - y), rate: diffRate(x, y) };
}
/** 項目どうしを並べた差（今 − 相手）。相手が null（記録のある店×日が無い）なら出さない（cmpVal の差） */
export const cmpDiffVal = (a: Cell | undefined, b: Cell | null | undefined, m: View['metric']): number | null => cmpVal(a, b, m).diff.v;

/** 表の列の名前（表・上の帯・マスの読み上げで同じ）。週・月の枠は、足りない枠に「一部」 */
export function colLabelOf(ds: Dataset, v: View, k: number): string {
  // 推移のまとまりの名前は、期間の暦をずらしたもの（取得できた日の端から作らない。UI75-06・UI75b-05）
  if (v.axis === 'trend') { const b = trendBlocks(ds, v).find((x) => x.k === k); return !b ? '' : b.from && b.to ? selLabel(ds, selRange(ds, b.from, b.to)).replace(b.from === b.to ? /$^/ : /\(.\)/g, '') : selLabel(ds, selShift(ds, selOfView(ds, v), -b.shift)).replace(/\(.\)/g, ''); }
  if (v.axis === 'date') {
    const dc = dateCols(ds, v);
    const b = dc?.bs[k];
    if (!b) return '';
    const rec = b.dates.some((d) => dayState(ds, v.store, d) === 'rec');
    return b.label + (b.partial ? '（一部）' : '') + (rec ? '' : '（記録なし）');
  }
  return v.axis === 'hour' ? `${k}時` : `${ds.stores[k]}店`;
}
/**
 * 表の列の範囲（マスを開くとき、その列の範囲で開く）。期間の正本（vsel）の一部として返す（UI72c-02）：
 * 日・週・月の枠はその枠の暦の日、推移のまとまりは期間を暦の上でずらしたもの
 */
export function colSelOf(ds: Dataset, v: View, k: number, vsel: DateSelection): DateSelection {
  if (v.axis === 'date') { const b = dateCols(ds, v)?.bs[k]; return b ? selSub(ds, vsel, b.ymds) : selSub(ds, vsel, []); }
  if (v.axis === 'trend') { const b = trendBlocks(ds, v).find((x) => x.k === k); return !b ? vsel : b.from && b.to ? selRange(ds, b.from, b.to) : selShift(ds, vsel, -b.shift); }
  return vsel;
}
/** 表の列に入る日（取得できた日） */
export const colDatesOf = (ds: Dataset, v: View, k: number, vsel: DateSelection): number[] => colSelOf(ds, v, k, vsel).dates;

/**
 * 列のマスを開くときの範囲。記録のある日が無い列（記録の無い週など）は null（開かない。空の範囲で開くと全期間などに広がる。UI73-01）。
 * 表・上の帯（日ごとの柱）・グラフの枠から開くとき、同じ決まりで使う
 */
export function openableSel(ds: Dataset, v: View, k: number, vsel: DateSelection): DateSelection | null {
  const s = colSelOf(ds, v, k, vsel);
  return s.dates.some((d) => dayState(ds, v.store, d) === 'rec') ? s : null;
}

/**
 * 並べているときの行：今の行に、相手だけにある行（今の範囲では売れていない）を足す（UI77-05）。
 * 足した行の今の値は 0（今の側に記録はあるので、売れていない＝0。差の列は cmpVal が相手の値の分だけマイナスにする）
 */
export function withBaseRows(rows: TableRow[], base: { rows: Map<number, Cell> } | null | undefined): TableRow[] {
  if (!base) return rows;
  const have = new Set(rows.map((r) => r.id));
  const add = [...base.rows.keys()].filter((id) => !have.has(id)).map((id): TableRow => ({ id, t: [0, 0, 0, 0] as Cell, c: new Map(), ex: null }));
  return add.length ? [...rows, ...add] : rows;
}
