// 表：行＝今の階層の項目、列＝日別／時間帯／店舗
// 名前を右へスワイプ → 集計から外すチェック。外した行は左へスワイプで戻す。
import { useMemo, useRef, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { useApp, LV } from '../state/store';
import { metricScale, shownCell } from '../lib/metrics';
import { cmpDiffVal, cmpVal, colLabelOf, sortRows, metricVal, withBaseRows, zero, type TableData, type Cell } from '../lib/agg';
import { hn, hRange } from '../lib/period';
import { cellMain, cellSub, fmtInt, fmtQty, money, unitLabel } from '../lib/fmt';
import { useSwipe, useEdgeCue, buzz } from './useSwipe';
import { useLongPress } from './useLongPress';
import { Delta } from './Delta';
import type { Base, CmpRow } from './useTable';
import { toast, changeView } from './toast';
import { abcOf } from '../lib/abc';
import type { Dataset } from '../data/importer';
import { abcActive } from '../lib/abc';
import { exKey, exNode } from '../lib/sql';

export const CMPC = ['#338ced', '#00a888', '#9887ef', '#e24d8b', '#0aac23', '#1a9fc0', '#8f9a1c'];
export const OTHER = '#64748b';

export function SalesTable({ data, base, cmpRow, color, onCell, onPeek, onScope, chk, setChk, mg, setMg, picked, onPick, wrapRef, dayState }: {
  /** 日付の列の頭の印（同じ曜日の真ん中と比べた位置。lib/profiles.ts dayStates）。列の番号 → 状態 */ dayState?: Map<number, { r: number; st: 'low' | 'mid' | 'high' | null }>;
  /** 「○○ 計」を押したとき：見る範囲（全部門・野菜・果物…）を選び直す */
  onScope: () => void;
  data: TableData; color: Map<number, string>;
  /** 項目どうしを並べるとき：相手の行（表の下に「相手」と「差」の行を出す） */ cmpRow?: CmpRow;
  /** 比べる期間の行ごとの合計（比較しないときは undefined、比べる日がないときは null） */
  base?: Base;
  onCell: (rowId: number | null, colKey: number | null) => void;
  /** 長押し：行のプレビュー（null は「計」の行） */
  onPeek: (key: string | null) => void;
  chk: boolean; setChk: (on: boolean) => void;
  /** 同じ単品をまとめる：チェックの表示・選んだ商品 */
  mg: boolean; setMg: (on: boolean) => void; picked: ReadonlySet<number>; onPick: (id: number) => void;
  wrapRef: RefObject<HTMLElement | null>;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const set = useApp((s) => s.set);
  const tbRef = useRef<HTMLTableElement>(null);
  const lvl = data.level;
  const nameOf = (key: string) => { const [l, id] = exNode(key); return ds.levels[l][id][0]; };
  const toggle = (key: string) => {
    buzz();
    set((s) => ({ ex: s.ex.includes(key) ? s.ex.filter((x) => x !== key) : [...s.ex, key] }));
  };
  const pick = (id: number) => { buzz(); onPick(id); };
  const swipe = useSwipe(tbRef, {
    chk,
    setChk: (on) => {
      setChk(on);
      if (on) toast('名前をタップでも外せます');
      else if (useApp.getState().v.ex.length) toast('外した行は左へスワイプで戻せます');
    },
    mg,
    setMg: (on) => {
      // まとめられるのは商品の行だけ（部門・ライン・クラスの行では開かない）
      if (on && lvl !== 3) { toast('まとめられるのは商品の行です。クラスの中まで進むか、行を「商品」にしてから、左へスワイプしてください'); return; }
      setMg(on);
      if (on) toast('まとめる商品を選んでください（右へスワイプで閉じる）');
    },
    ownEx: (key) => useApp.getState().v.ex.includes(key),
    restore: (key) => changeView(`${nameOf(key)}を集計に戻しました`, () => set((s) => ({ ex: s.ex.filter((x) => x !== key) }))),
  });
  useEdgeCue(wrapRef, tbRef);
  const lp = useLongPress(wrapRef, 'tbody tr[data-key], tbody tr.sum', (tr) => { if (!chk && !mg) onPeek(tr.dataset.key ?? null); });
  const gsize = useMemo(() => new Map((ds.groups ?? []).map((g) => [g.id, g.members.length])), [ds]);
  const swallowed = () => swipe.swallowed() || lp.fired();

  // 並べているときは、今の行と相手の行の和集合（相手の側にだけ明細がある行も出す。差の列の合計が全体の差と合う。UI77-05）
  const rowsAll = useMemo(() => withBaseRows(data.rows, base), [data.rows, base]);
  const onlyBase = useMemo(() => new Set(rowsAll.filter((r) => !data.rows.includes(r)).map((r) => r.id)), [rowsAll, data.rows]);
  const sorted = useMemo(() => sortRows(ds, v, rowsAll, base?.rows, base?.cur), [ds, v, rowsAll, base]);
  const hidden = v.hideEx && !chk ? sorted.filter((r) => r.ex).length : 0;
  const abcCls = useMemo(() => (abcActive(v, lvl) ? abcOf(data.rows.filter((r) => !r.ex).map((r) => ({ id: r.id, v: r.t[1] }))).cls : null), [lvl, v.abc, data.rows]);
  const rows0 = hidden ? sorted.filter((r) => !r.ex) : sorted;
  const rows = abcCls ? rows0.filter((r) => abcCls.get(r.id) === v.abc) : rows0;
  // 列の名前は集計結果と一組（data.colLabels）。今の指定から作り直さない（UI73-02）
  const colLabel = (k: number) => data.colLabels?.get(k) ?? colLabelOf(ds, v, k);
  const outH = (k: number) => v.axis === 'hour' && v.h1 != null && v.h2 != null && (k < v.h1 || k > v.h2);
  // 1日平均（v.per）：足せる量だけ、列ごとの記録のある日で割る（分母は集計結果の den・denTot。lib/metrics.ts の perDayCell）。
  // 単価・値引率は同じセルから計算し直すので変わらない。最終販売は対象外
  const perOn = v.per === 'day' && metricScale(v.metric) !== 'stat';
  const shown = <T extends Cell | null | undefined>(c: T, k: number | null): T | undefined => {
    if (!c || !perOn) return c;
    const n = k == null ? data.denTot ?? 0 : data.den?.get(k) ?? 0;
    return (shownCell(c, n, 'day') ?? undefined) as T | undefined;
  };
  // 列が1つだけなら、その列は「合計」と同じ数字なので出さない（同じ数字を2回並べない）
  const cols = data.colKeys.length === 1 ? [] : data.colKeys;
  const maxCol = Math.max(1, ...rows.filter((r) => !r.ex).flatMap((r) => data.colKeys.map((k) => { const c = shown(r.c.get(k), k); const x = c ? metricVal(c, v.metric) : 0; return x && Number.isFinite(x) ? Math.abs(x) : 0; })));
  // 差は「落ちた順」から（どこが落ちたかを先に見たいので）。ほかは大きい順から
  const first = (k: string) => (k === 'chg' ? 'a' : 'd') as 'a' | 'd';
  const sortBy = (k: string) => set((s) => (!s.sx || s.sk !== k ? { sk: k, sd: first(k), sx: true } : s.sd === first(k) ? { sd: first(k) === 'a' ? 'd' : 'a' } : { sk: 'tot', sd: 'd', sx: false }));
  const arrow = (k: string) => (v.sx && v.sk === k ? (v.sd === 'a' ? ' ↑' : ' ↓') : '');
  const sortAttr = (k: string) => ({
    'aria-sort': (v.sx && v.sk === k ? (v.sd === 'a' ? 'ascending' : 'descending') : 'none') as 'ascending' | 'descending' | 'none',
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortBy(k); } },
  });
  /** キーボード：Enter・スペースで押す（タップと同じ動き） */
  const keyPress = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  /** 表の中は矢印キーで動く（名前の列から右へ、上下の行へ） */
  const arrows = (e: KeyboardEvent<HTMLTableElement>) => {
    const d = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] } as Record<string, [number, number]>)[e.key];
    const cell = (e.target as HTMLElement).closest('td,th') as HTMLTableCellElement | null;
    if (!d || !cell) return;
    const tr = cell.parentElement as HTMLTableRowElement, all = [...tbRef.current!.rows];
    const r = all.indexOf(tr) + d[0], c = cell.cellIndex + d[1];
    const next = all[r]?.cells[c] as HTMLElement | undefined;
    if (next) { e.preventDefault(); next.focus(); }
  };
  const drill = (id: number) => { if (lvl < 3) set({ path: chainOf(ds, lvl, id), flat: null }); else onCell(id, null); };
  const cellTap = (rowId: number | null, k: number | null) => { if (!swallowed()) onCell(rowId, k); };

  /**
   * 比べた値（今・相手・差・増減率）は、行も計も cmpVal の1か所（lib/agg.ts）。画面で差や率を計算し直さない。
   * 相手の集計が無い（記録なし・集計中）は null。相手に記録はあるがこの行が無い＝売れていない（0）。rowId=-1 は外した行（比べない）
   */
  const cv = (rowId: number | null) => {
    if (base == null || rowId === -1) return null;
    return cmpVal(rowId == null ? base.ctot : base.cur.get(rowId), rowId == null ? base.tot : base.rows.get(rowId), v.metric);
  };
  const dl = (_c: Cell, rowId: number | null) => {
    if (base === undefined) return null;
    return <Delta m={cv(rowId)?.rate ?? null} />;
  };
  /** 比べる期間との差（今の指標の単位）。rowId=-1 は外した行（比べない） */
  const diffTd = (_c: Cell, rowId: number | null) => {
    if (base === undefined) return null;
    const d = cv(rowId)?.diff.v;
    if (d == null) return <td className="n chg" tabIndex={-1}>—</td>;
    // 数量の差は 1日平均で小数になるので fmtQty（表のマスと同じ。UI77-09）
    const txt = v.metric === 'a' || v.metric === 'd' ? money(Math.abs(d), v.unit, false) : v.metric === 'p' ? fmtInt(Math.abs(d)) : fmtQty(Math.abs(d));
    return <td className={'n chg ' + (d > 0 ? 'up' : d < 0 ? 'dn' : '')} tabIndex={-1}>{d > 0 ? '＋' : d < 0 ? '−' : '±'}{txt}</td>;
  };
  const td = (c0: Cell | undefined, k: number | null, rowId: number | null, heat = true) => {
    const c = shown(c0, k);
    const ox = k != null && outH(k);
    // 数量・金額が 0 でも、値引があれば空欄にしない（値引だけの明細を見落とさない）
    // 相手にのみ明細がある行の合計のマス：今は 0 の明細として、指標ごとの表示（cellMain）と増減率（−100% など。単価は算出不可で —）を出す（UI77b）
    if (k == null && rowId != null && onlyBase.has(rowId) && base) return <td key="t" className="n" tabIndex={-1} onClick={() => cellTap(rowId, k)} onKeyDown={keyPress(() => cellTap(rowId, k))}><span className="mut">{cellMain(zero(), v) || '算出不可'}</span>{dl(zero(), rowId)}</td>; // 表示は指標ごとの決まり（単価は数量が 0 なので算出不可）
    if (!c || (!c[0] && !c[1] && !c[2])) return <td key={k ?? 't'} className={'n' + (ox ? ' ox' : '')} tabIndex={-1} onClick={() => cellTap(rowId, k)} onKeyDown={keyPress(() => cellTap(rowId, k))} />;
    const x = metricVal(c, v.metric) || 0;
    const bg = v.metric === 'l' ? undefined : heat && k != null && !ox ? `color-mix(in srgb, var(--co) ${Math.round((Math.abs(x) / maxCol) * 45)}%, transparent)` : undefined;
    const lsay = v.metric === 'l' && c.ls ? `店×日${c.ls.n}件の中央値 ${hn(c.l!)}${c.ls.q1 != null ? `・真ん中の半分 ${hRange(c.ls.q1, c.ls.q3!)}` : ''}・日ごとの遅い店 ${hn(c.ls.top)}` : undefined;
    return (
      <td key={k ?? 't'} className={'n' + (ox ? ' ox' : '') + (k == null ? ' tot' : '')} style={{ background: bg }} tabIndex={-1} title={lsay} aria-label={lsay}
        onClick={() => cellTap(rowId, k)} onKeyDown={keyPress(() => cellTap(rowId, k))}>
        {cellMain(c, v)}
        {v.metric === 'l' ? (c.ls?.q1 != null && c.ls.q3 != null && c.ls.q1 !== c.ls.q3 ? <small className="sub2"><span>{hRange(c.ls.q1, c.ls.q3)}</span></small> : null)
          : k == null && base !== undefined ? dl(c, rowId) : (cellSub(c, v) || cellSub(c, v, 'sub2')) ? <small className="sub2"><span>{cellSub(c, v)}</span>{cellSub(c, v, 'sub2') && <span>{cellSub(c, v, 'sub2')}</span>}</small> : null}
      </td>
    );
  };

  let ri = 0;
  return (
    <>
      <table ref={tbRef} className={'tb' + (chk ? ' chk' : '') + (mg ? ' mg' : '')} onKeyDown={arrows} aria-label={`${LV[lvl]}ごとの売上。名前で Enter：中へ／矢印キーで数字へ、数字で Enter：グラフ`}>
        <thead>
          <tr>
            <th className="nm" onClick={() => !chk && !mg && sortBy('name')} {...sortAttr('name')}>
              {chk && <button className="ckdone" onClick={(e) => { e.stopPropagation(); setChk(false); }}>完了</button>}
              {mg && <button className="ckdone" onClick={(e) => { e.stopPropagation(); setMg(false); }}>閉じる</button>}
              {LV[lvl]}（{rows.length}）{arrow('name')}
            </th>
            <th className="n" onClick={() => sortBy('tot')} {...sortAttr('tot')}>{v.metric === 'l' ? '期間（中央値）' : `${perOn ? (metricScale(v.metric) === 'ratio' ? '期間の単価' : '1日平均') : '合計'}(${unitLabel(v)})`}{arrow('tot')}</th>
            {base !== undefined && <th className="n chg" onClick={() => sortBy('chg')} {...sortAttr('chg')}>差{base?.sides.perDay || perOn ? '（1日平均）' : ''}{arrow('chg')}</th>}
            {cols.map((k) => { const ds0 = dayState?.get(k); return <th key={k} className={'n' + (outH(k) ? ' ox' : '')} onClick={() => sortBy('c:' + k)} {...sortAttr('c:' + k)}>{colLabel(k)}{arrow('c:' + k)}{ds0 && ds0.st && ds0.st !== 'mid' && <span className={'dst ' + ds0.st} title="同じ曜日の真ん中と比べた位置">{ds0.st === 'high' ? '高い' : '低い'} {ds0.r.toFixed(1)}</span>}</th>; })}
          </tr>
        </thead>
        <tbody>
          <tr className="sum">
            <td className="nm pick" tabIndex={0} role="button" aria-label={`見る範囲を替える（いま：${v.path.length ? ds.levels[v.path.length - 1][v.path[v.path.length - 1]][0] : '全部門'}）`}
              onClick={() => { if (!swallowed() && !chk && !mg) onScope(); }} onKeyDown={keyPress(() => onScope())}>
              <span className="nw"><span className="tx">{v.path.length ? ds.levels[v.path.length - 1][v.path[v.path.length - 1]][0] : '全部門'} 計</span></span></td>
            {td(data.tot, null, null, false)}
            {diffTd(data.tot, null)}
            {cols.map((k) => td(data.totCol.get(k), k, null, false))}
          </tr>
          {cmpRow && (() => {
            // 項目どうしを並べる（UI71-06）：相手の行と、差（今−相手）の行。同じ店・期間・時間帯・列
            // null＝記録のある店×日が無い（0 ではない。UI71b-05）
            const plain = (c: Cell | null | undefined, k: string | number) => <td key={k} className="n" tabIndex={-1}>{c === null ? <small className="mut">記録なし</small> : cellMain(c ?? [0, 0, 0, 0] as Cell, v)}</td>;
            // 記録があるか（null＝記録のある店×日が無い）は、両方の側で同じ判定（同じ店×日で項目だけ替えるため）。
            // 記録がある列で今の側の行が無いのは「売れていない」＝0。差は出す（UI71c-02）。単価など 0 から出せない指標は「—」
            const dif = (a0: Cell | undefined, b0: Cell | null | undefined, k: string | number) => {
              const d = cmpDiffVal(a0, b0, v.metric);
              if (d == null) return <td key={k} className="n" tabIndex={-1}>—</td>;
              const t = v.metric === 'a' || v.metric === 'd' ? money(Math.abs(d), v.unit, false) : fmtInt(Math.abs(d));
              return <td key={k} className={'n chg ' + (d > 0 ? 'up' : d < 0 ? 'dn' : '')} tabIndex={-1}>{d > 0 ? '＋' : d < 0 ? '−' : '±'}{t}</td>;
            };
            return <>
              <tr className="sum cmpr"><td className="nm"><span className="nw"><span className="tx">⇄ {cmpRow.name}</span></span></td>{plain(shown(cmpRow.tot, null), 't')}{base !== undefined && <td className="n chg" />}{cols.map((k) => plain(shown(cmpRow.col.get(k), k), k))}</tr>
              <tr className="sum cmpr"><td className="nm"><span className="nw"><span className="tx">差（今−{cmpRow.name}）</span></span></td>{dif(shown(data.tot, null), shown(cmpRow.tot, null), 't')}{base !== undefined && <td className="n chg" />}{cols.map((k) => dif(shown(data.totCol.get(k), k), cmpRow.col.get(k) === null ? null : shown(cmpRow.col.get(k), k), k))}</tr>
            </>;
          })()}
          {rows.map((r) => {
            const [name, , code] = ds.levels[lvl][r.id];
            const key = exKey(lvl, r.id);
            const rc = !r.ex ? color.get(r.id) : undefined;
            const gn = lvl === 3 ? gsize.get(r.id) : undefined;
            return (
              <tr key={r.id} data-key={key} className={(lvl < 3 ? 'dr' : 'leaf') + (r.ex ? ' exr' : '')}>
                <td className="nm" style={rc ? ({ '--rc': rc } as CSSProperties) : undefined}
                  tabIndex={0} aria-label={`${name}${gn ? `（${gn}つの商品をまとめた単品）` : ''}${r.ex ? '（集計から外しています）' : ''}${chk ? '：Enter で外す・戻す' : mg ? '：Enter でまとめる商品に選ぶ・外す' : lvl < 3 ? '：Enter で中へ' : '：Enter でグラフ'}`}
                  onKeyDown={keyPress(() => { if (chk) { if (r.ex !== 'anc') toggle(key); return; } if (mg) { pick(r.id); return; } drill(r.id); })}
                  onClick={() => { if (swallowed()) return; if (chk) { if (r.ex !== 'anc') toggle(key); return; } if (mg) { pick(r.id); return; } drill(r.id); }}>
                  <span className="nw">
                    {chk && (
                      <button className="ck2" style={{ '--i': ri++ } as CSSProperties} aria-pressed={!r.ex} disabled={r.ex === 'anc'} aria-label={`${name}を集計に含める`}
                        onClick={(e) => { e.stopPropagation(); if (r.ex !== 'anc') toggle(key); }}>
                        <svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10" /></svg>
                      </button>
                    )}
                    <span className="tx">{name}{lvl === 3 && gn ? <small className="gmk" title={`${gn}つの商品をまとめた単品`}>まとめ {gn}</small> : lvl === 3 && code ? <small>{code}</small> : null}</span>
                    {r.ex && <i className="exg">除外</i>}
                    {onlyBase.has(r.id) && <i className="exg" title="並べる相手の側にだけ明細がある行（今の側には明細がありません）">相手にのみ明細あり</i>}
                    {mg && lvl === 3 && (
                      <button className="ck2 mk2" aria-pressed={picked.has(r.id)} aria-label={`${name}をまとめる商品に選ぶ`}
                        onClick={(e) => { e.stopPropagation(); pick(r.id); }}>
                        <svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10" /></svg>
                      </button>
                    )}
                  </span>
                </td>
                {td(r.t, null, r.id, false)}
                {diffTd(r.t, r.ex ? -1 : r.id)}
                {cols.map((k) => td(r.c.get(k), k, r.id, !r.ex))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {hidden > 0 && <p className="mut pad">除外した {hidden} 行を隠しています</p>}
    </>
  );
}

/**
 * 構成比の色（金額の大きい順に上位7件）。表・帯・パネルで同じ色を使う。
 * 順位は外す前の値で決める（1件外しても、ほかの行の色は変わらない）。外した行は色を表示しないだけ。
 */
export function rankColors(rows: { id: number; t: Cell; ex?: unknown }[], level?: number, ds?: Dataset): Map<number, string> {
  // 部門は、データ全体の売上の順位で固定（期間・店・除外を変えても、どの画面でも同じ色）
  if (level === 0 && ds) return deptColors(ds);
  const m = new Map<number, string>();
  rows.filter((r) => r.t[1] > 0).sort((a, b) => b.t[1] - a.t[1]).slice(0, 7).forEach((r, i) => m.set(r.id, CMPC[i]));
  return m;
}

/** 部門の色の対応表：データ全体の金額の大きい順に上位7部門へ色（データごとに一度だけ計算） */
const deptCache = new WeakMap<Dataset, Map<number, string>>();
export function deptColors(ds: Dataset): Map<number, string> {
  let m = deptCache.get(ds);
  if (m) return m;
  const t = new Float64Array(ds.levels[0].length);
  const f = ds.facts;
  for (let k = 0; k < f.a.length; k++) t[f.dept[k]] += f.a[k];
  m = new Map();
  [...t.keys()].sort((a, b) => t[b] - t[a]).slice(0, 7).forEach((d, i) => m!.set(d, CMPC[i]));
  deptCache.set(ds, m);
  return m;
}

export function chainOf(ds: { levels: [string, number, string][][] }, l: number, id: number): number[] {
  const ids: number[] = [];
  let x = id;
  for (let k = l; k >= 0; k--) { ids.unshift(x); x = ds.levels[k][x][1]; }
  return ids;
}

