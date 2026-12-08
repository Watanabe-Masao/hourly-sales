import { useMemo } from 'react';
import { useSql, type SqlState } from '../data/useSql';
import { colExpr, compareSql, hourIn, shapeCompare, shapeTable, tableSql, tableWhere, type TableData, type Cell } from '../lib/agg';
import { nodeName, sideWhere } from '../lib/scope';
import { trendBlocks } from '../lib/period';
import { dateCols } from '../lib/grain';
import { selOfView } from '../lib/datesel';
import { SUMS } from '../lib/sql';
import { useApp, type View } from '../state/store';
import type { Dataset } from '../data/importer';
import { cmpSides, parseCmp, SD, storeDays, type Sides } from '../lib/compare';
import { cmpResult, cmpResultKey, sidesStatus, type CmpResult, type CmpStatus } from '../lib/cmpres';
import { ROOT, type Node } from '../lib/scope';
import { fillLast, lastRowsSql } from '../lib/lastsale';

/** 今の表示条件で表の集計を取る（問い合わせは共通の useSql で） */
export function useTable(): SqlState<TableData> & { stale: boolean } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const last = (v.metric === 'l' || v.sub === 'l' || v.sub2 === 'l') && v.axis !== 'hour';
  const sqls = useMemo(() => (ds ? [tableSql(ds, v), ...(last ? [lastRowsSql(ds, v)] : [])] : null), [ds, v, last]);
  const q = useSql(sqls, ([r, lr]) => {
    const t = shapeTable(ds!, v, r as unknown as Parameters<typeof shapeTable>[2]);
    return last && lr ? fillLast(v, t, lr.map((x) => ({ id: Number(x.id), sd: Number(x.sd), hx: x.hx == null ? null : Number(x.hx), ha: x.ha == null ? null : Number(x.ha) })), ds!) : t;
  }, [ds, v]);
  // 今の条件の結果がまだ来ていない（前の条件の結果を出している）
  return { ...q, stale: !!sqls && (q.loading || !q.fresh) };
}

/**
 * 比べる期間の集計。rows/tot は比べる側、cur/ctot は「両方そろった店・日」だけで集計した今の側。
 * 差・増減率は cur と rows で出す（片方しかない日を差に入れない）。比べる値がない行は rows に無く、差は「—」・並べ替えでは最後
 */
/** 行ごとの値（rows・cur・tot・ctot）は選んだ尺度にしたもの。res：比較結果の正本（要約・差・状態はここから読む。lib/cmpres.ts） */
export type Base = { rows: Map<number, Cell>; tot: Cell; cur: Map<number, Cell>; ctot: Cell; n: number; want: number; full: boolean; from: string; to: string; sides: Sides; res: CmpResult } | null;

const perDay = (t: { rows: Map<number, Cell>; tot: Cell }, n: number) => {
  const k = (c: Cell) => { for (let i = 0; i < 4; i++) c[i] /= n; };
  t.rows.forEach(k); k(t.tot);
};

/** 比べる期間の集計（行ごとの合計と全体）。比べないとき・比べる日がないときは null */
export function useCompare(): SqlState<Base> & { off: boolean; stale: boolean; /** 記録の無い側（並べられない） */ empty: 'cur' | 'base' | null; /** 集計の前の2つの側（比べ方の切り替え・説明は、集計の有無に関係なく出す。UI76-01） */ sides: Sides | null; /** 集計の前に決まる状態（記録なし・全日未取込・共通店舗なし・対応日なし。lib/cmpres.ts） */ status: CmpStatus | null } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  // 並べる相手（共通の設定）から、基準と相手の店×日の組を作る。項目を並べるのは表では出さない（グラフで見る）
  const cmp = parseCmp(v.cmp);
  const node: Node = v.path.length ? [v.path.length - 1, v.path[v.path.length - 1]] : ROOT;
  const cp = useMemo(() => (ds && cmp.k !== 'node' ? cmpSides(ds, cmp, selOfView(ds, v), v.store, node, v.cpop) : null), [ds, v]); // eslint-disable-line react-hooks/exhaustive-deps
  // 比べるための集計は、表の SQL とは別（列の並べ方に左右されない。lib/agg.ts の compareSql）。店は組の中に入っているので、店の絞り込みは外す
  // 記録の無い側があれば並べない（0 として差を作らない。UI71-02）
  // 鮮度の key（どの条件の比較結果か）。期間・店・項目・時間帯・絞り込み・除外も入れる
  const key = cmpResultKey(v, JSON.stringify([v.period, v.from, v.to, v.store, v.path, v.h1, v.h2, v.sel, v.ex]));
  const sqls = useMemo(() => (ds && cp && cp.base.length && cp.cur.length ? [compareSql(ds, { ...v, store: -1 }, cp.base), compareSql(ds, { ...v, store: -1 }, cp.cur)] : null), [ds, v, cp]);
  const q = useSql(sqls, ([rb, rc]) => {
    const tb = shapeCompare(rb as unknown as Parameters<typeof shapeCompare>[0]);
    const tc = shapeCompare(rc as unknown as Parameters<typeof shapeCompare>[0]);
    // 比較結果の正本は、尺度をかける前の元の集計値から作る（尺度は cmpResult が1か所でかける）
    const res = cmpResult(ds!, cp!, [...tc.tot] as Cell, [...tb.tot] as Cell, v.metric, v.per ?? 'sum', key);
    // 長さの違う期間は、両方を1日平均（記録のある日あたり）にそろえて差を出す（UI71-01）
    // 1日平均を選んでいるときも、両方の側をそれぞれの記録のある日で割る（v.per。表のマスと同じ尺度）
    if (cp!.perDay || v.per === 'day') { perDay(tb, cp!.baseDays); perDay(tc, cp!.curDays); }
    const bd = cp!.baseDates;
    return { res, rows: tb.rows, tot: tb.tot, cur: tc.rows, ctot: tc.tot, n: cp!.pairs?.n ?? cp!.curDays, want: cp!.pairs?.want ?? cp!.curDays, full: cp!.pairs?.full ?? true, from: bd.length ? ds!.dates[bd[0]].label : '', to: bd.length ? ds!.dates[bd[bd.length - 1]].label : '', sides: cp! } as Base;
  }, [ds, v, cp]);
  const empty = cp ? (!cp.base.length ? 'base' : !cp.cur.length ? 'cur' : null) : null;
  // 今の相手の集計が届くまで、前の相手の数字は出さない（グラフの並べる欄と同じ。UI71c-03）
  // 今の条件の key と同じ結果だけを出す（古い比較の数字を新しい条件で出さない。T76-10）
  const fresh = !!q.data && q.data.res.key === key;
  return { ...q, empty, sides: cp, status: cp ? sidesStatus(cp) : null, data: sqls && q.fresh && fresh ? q.data : null, off: v.cmp === 'off', stale: !!sqls && (q.loading || !q.fresh) };
}

/**
 * 表で項目どうしを並べる（UI71-06）：相手の項目の、表と同じ列ごとの合計。表の下に「相手」と「差」の行として出す。
 * 条件は「両方に共通・基準だけ・相手だけ」に分ける（lib/compare.ts の sideConds。絞り込みは基準だけ、除外は両方。UI71b-03）。
 * 記録のある店×日が無い列は 0 ではなく「記録なし」（null）にする（UI71b-05）
 */
/** 表で並べる相手の項目の、列ごとの合計の SQL。範囲（期間・店・時間帯）は表と同じ。項目・絞り込み・除外は、グラフと同じ sideWhere（UI71c-01） */
export function cmpRowSql(ds: Dataset, v: View): string {
  const c = parseCmp(v.cmp);
  if (c.k !== 'node') throw new Error('項目を並べるときだけ');
  const w = [...tableWhere(ds, { ...v, path: [], sel: v.sel.map(() => []) }), ...sideWhere(ds, c, { ex: v.ex, sel: v.sel }, c.node, 'base')];
  return `SELECT ${colExpr(ds, v)} AS k, ${SUMS} FROM facts WHERE ${w.join(' AND ')} GROUP BY 1`;
}
export type CmpRow = { name: string; tot: Cell | null; col: Map<number, Cell | null> } | null;
export function useCmpRow(): SqlState<CmpRow> & { stale: boolean } {
  const ds = useApp((s) => s.ds);
  const v = useApp((s) => s.v);
  const c = parseCmp(v.cmp);
  const sqls = useMemo(() => (ds && c.k === 'node' ? [cmpRowSql(ds, v)] : null), [ds, v]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useSql(sqls, ([r]) => {
    const has = storeDays(ds!);
    const stores = v.store >= 0 ? [v.store] : ds!.stores.map((_, i) => i);
    const days = selOfView(ds!, v).dates;
    const rec = (sts: number[], dd: number[]) => sts.some((st) => dd.some((d) => has.has(st * SD + d)));
    // 列ごとに、記録のある店×日があるか（日別＝その日、店＝その店、時間帯・推移＝今の範囲・そのまとまり）
    const blocks = v.axis === 'trend' ? new Map(trendBlocks(ds!, v).map((b) => [b.k, b.dates])) : null;
    const dc = dateCols(ds!, v);
    const colRec = (k: number) => (v.axis === 'date' ? rec(stores, dc ? dc.bs[k]?.dates ?? [] : [k]) : v.axis === 'store' ? rec([k], days) : blocks ? rec(stores, blocks.get(k) ?? []) : rec(stores, days));
    const got = new Map(r.map((x) => [Number(x.k), [Number(x.q), Number(x.a), Number(x.disc), Number(x.dx)] as Cell]));
    const keys = v.axis === 'date' ? dc?.keys ?? days : v.axis === 'store' ? stores : v.axis === 'trend' ? [...blocks!.keys()] : ds!.hours;
    const col = new Map<number, Cell | null>();
    for (const k of keys) col.set(k, colRec(k) ? got.get(k) ?? [0, 0, 0, 0] as Cell : null);
    const any = rec(stores, days);
    const tot: Cell | null = any ? [0, 0, 0, 0] as Cell : null;
    // 合計の列は表と同じ決まり：時間帯の列は時間帯の範囲だけ、推移の列は今の期間（0）だけ
    if (tot) for (const [k, cell] of got) if (v.axis === 'hour' ? hourIn(v, k) : v.axis === 'trend' ? k === 0 : true) for (let i = 0; i < 4; i++) tot[i] += cell[i];
    return { name: c.k === 'node' ? nodeName(ds!, c.node) : '', tot, col } as CmpRow;
  }, [ds, v]);
  return { ...q, data: sqls && q.fresh ? q.data : null, stale: !!sqls && (q.loading || !q.fresh) };
}

type Part = { stale: boolean; error: string | null };
/**
 * 表の数字・見出し・操作が、同じ今の指定の集計に属しているか（UI73b-01）。表・並べる相手・項目を並べる行のどれかが
 * 集計中・失敗なら false（上の帯は描かず、マスは開かず、差は出さない）。cmp は並べていないとき undefined
 */
export const readyOf = (table: Part, cmp: Part | undefined, row: Part): boolean =>
  !table.stale && !table.error && (!cmp || (!cmp.stale && !cmp.error)) && !row.stale && !row.error;
