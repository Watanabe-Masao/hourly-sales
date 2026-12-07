// グラフと内訳パネル：表のマスをタップすると開く。
// 内訳（ツリーマップ）・時間別・時間の売れ方・日別を、同じ範囲・同じ色で連動させる。
//
// 決まり（レビューで決めたこと）
//  ・色は項目について回る。項目を開いた時点で一度決めたら、範囲を絞っても変えない
//  ・範囲を変えるのは「なぞる」か「絞るボタン」だけ。タップは読み出すだけ。変えたら必ず戻せる
//  ・問い合わせは useSql で（古い応答を捨てる・読み込み中・失敗）
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSql } from '../../data/useSql';
import { useApp, useCond, LV } from '../../state/store';
import { discRate, type Cell } from '../../lib/agg';
import { money, fmtInt, DISC_DEF } from '../../lib/fmt';
import {
  ancestors, nodeName, panelSql, parentOf, reach, sameArr, sameNode, shapePanel, siblings, siblingSql, sumAt,
  type Node, type PanelData, type Row, type Scope,
} from '../../lib/scope';
import { EChart, type PickPhase } from '../EChart';
import { Shell } from '../Shell';
import { dText, hLabel, hourLabel, hn } from '../../lib/period';
import { rateTxt } from '../../lib/fmt';
import { chainOf, CMPC, OTHER } from '../SalesTable';
import { toast, changeView } from '../toast';
import { tapRow } from '../a11y';
import { useHintOnce } from '../hint';
import { useBack } from '../useBack';
import { BACK } from '../../lib/back';
import { barLineOption, type Seg } from './charts';
import { Treemap, type TmItem } from './Treemap';
import { KidsTime } from './KidsTime';
import { Bars, HeatRows, MoveList, RankBars, Rate } from './GraphB';
import { HeatDrill } from './HeatDrill';
import { haveSql, moveOf, shapeTrend, shareOf, trendSql, weekBlocks, weekLabel } from '../../lib/trend';
import { useVariant } from '../variant';

/** なぞっている途中（peek でなければ）／タップで読み出している棒（peek） */
type Drag = { k: 'h' | 'd'; lo: number; hi: number; peek?: boolean } | null;


const nodeKey = (n: Node) => n.join(':');

/** パネルの状態（重なり画面を離れて戻ったときに元どおりにするため） */
export type PanelMemo = { sc: Scope; orig: Scope; stack: Node[]; hl: number | null; dp: Node[] | null; line: 'cum' | 'disc'; /** B：見ているグラフ（時間帯・内訳・日別） */ view?: GView };
type GView = 'h' | 'k' | 'd' | 't';

export function CellPanel({ init, pdates, tableHours, tableColors, tableLevel, onClose, onExit, onStockout, onMatrix, memo, onMemo }: {
  init: Scope; pdates: number[]; tableHours: number[]; tableColors: Map<number, string>; tableLevel: number;
  /** ひとつ前の画面へ */ onClose: () => void;
  /** 重なり画面をすべて閉じて表へ */ onExit?: () => void;
  /** 商品のとき：売り切れの疑い（最後に売れた時刻の日別推移）へ */ onStockout?: (item: number, store: number | null, date: number | null) => void;
  /** 日×時間帯の表へ */ onMatrix?: (sc: Scope) => void;
  /** 前に離れたときの状態（戻ったら元どおりにする） */ memo?: PanelMemo;
  onMemo?: (m: PanelMemo) => void;
}) {
  const ds = useApp((s) => s.ds)!;
  const v = useApp((s) => s.v);
  const cond = useCond();
  const set = useApp((s) => s.set);
  const [sc, setSc] = useState<Scope>(memo?.sc ?? init);
  const [orig, setOrig] = useState<Scope>(memo?.orig ?? init);
  const [stack, setStack] = useState<Node[]>(memo?.stack ?? []);
  const [hl, setHlRaw] = useState<number | null>(memo?.hl ?? null);
  const [dp, setDp] = useState<Node[] | null>(memo?.dp ?? null);
  const [line, setLine] = useState<'cum' | 'disc'>(memo?.line ?? 'cum');
  // B（試し中）：グラフを1つずつ切り替えて見る
  const isB = useVariant((s) => s.ab) === 'b';
  const [view, setView] = useState<GView>(memo?.view ?? 'h');
  const memoRef = useRef(onMemo);
  memoRef.current = onMemo;
  useEffect(() => { memoRef.current?.({ sc, orig, stack, hl, dp, line, view }); }, [sc, orig, stack, hl, dp, line, view]);
  const [drag, setDrag] = useState<Drag>(null);
  const [sibOpen, setSibOpen] = useState(false);
  const mi = v.metric === 'q' ? 0 : 1;
  const fmt = (x: number) => (mi ? money(x, v.unit) : fmtInt(x) + '点');

  const sqls = useMemo(() => { const q = panelSql(ds, sc, pdates, cond); return [q.kidsH, q.kidsD, q.tot]; }, [ds, sc, pdates, cond]);
  const q = useSql(sqls, ([a, b, t]) => ({ sc, d: shapePanel(ds, sc, a as unknown as Row[], b as unknown as Row[], (t[0] || {}) as Record<string, number>) }));
  const sibQ = useSql(sibOpen && sc.node[0] >= 0 ? [siblingSql(ds, sc.node, sc, mi, cond)] : null, ([r]) => {
    const m = new Map(r.map((x) => [Number(x.k), Number(x.v)]));
    return siblings(ds, sc.node).map((id) => ({ id, v: m.get(id) || 0 })).sort((a, b) => b.v - a.v);
  });

  // B の「推移」：選んだ期間の最後の日から、週（7日）ずつさかのぼって比べる（見ているときだけ問い合わせる）
  const weeks = useMemo(() => weekBlocks(ds.dates, pdates.length ? pdates[pdates.length - 1] : ds.dates.length - 1), [ds, pdates]);
  const tq = useSql(isB && view === 't' && weeks.length >= 2 ? [trendSql(ds, sc, weeks, cond), haveSql(sc, weeks)] : null, ([r, h]) => shapeTrend(r, h, weeks, ds.dates, mi), [weeks, mi]);
  const [mvTab, setMvTab] = useState<'up' | 'dn'>('up');
  // 推移の見方：売上の差／構成比の差（全体の増減に左右されずに、中で何が伸びたかを見る）
  const [mvKind, setMvKind] = useState<'amt' | 'share'>('amt');
  const [wPeek, setWPeek] = useState<number | null>(null);

  // 結果は、それを問い合わせたときの範囲と組にして持つ。今の範囲と違えば薄く出しておく
  const data: PanelData | null = q.data?.d ?? null;
  const dsc = q.data?.sc ?? sc;
  const stale = q.loading || !q.fresh;

  // 範囲が変わったら、読み出し中の棒は消す
  useEffect(() => { setDrag(null); setWPeek(null); }, [sc]);

  const hIdx = useMemo(() => { const s = new Set(dsc.hours); return ds.hours.map((h, i) => (s.has(h) ? i : -1)).filter((i) => i >= 0); }, [ds, dsc.hours]);
  const hSel = useMemo(() => new Set(hIdx), [hIdx]);
  const tH = useMemo(() => new Set(tableHours), [tableHours]);
  const ox = useMemo(() => (i: number) => !tH.has(ds.hours[i]), [tH, ds]);
  const dIdx = pdates;
  const dSelN = useMemo(() => { const s = new Set(dsc.dates); return new Set(dIdx.map((k, n) => (s.has(k) ? n : -1)).filter((n) => n >= 0)); }, [dIdx, dsc.dates]);

  const kidsOK = !!data && dsc.node[0] < 3 && data.kidsH.size > 1;

  // 色：項目を開いた最初の結果で決めて、その項目のあいだは変えない
  const colCache = useRef(new Map<string, Map<number, string>>());
  const col = useMemo(() => {
    const m0 = new Map<number, string>();
    if (!data || !kidsOK) return m0;
    const key = nodeKey(dsc.node) + '|' + mi;
    const hit = colCache.current.get(key);
    if (hit) return hit;
    const rk = [...data.kidsH.entries()].map(([id, H]) => [id, sumAt(H, hIdx)[mi]] as const).sort((a, b) => b[1] - a[1]);
    const used = new Set<string>();
    if (data.CL === tableLevel) rk.forEach(([id]) => { const c = tableColors.get(id); if (c) { m0.set(id, c); used.add(c); } });
    const free = CMPC.filter((c) => !used.has(c));
    let n = m0.size;
    rk.forEach(([id]) => { if (m0.has(id)) return; m0.set(id, n < 7 && free.length ? free.shift()! : OTHER); n++; });
    colCache.current.set(key, m0);
    return m0;
  }, [data, kidsOK, dsc.node, mi]); // eslint-disable-line react-hooks/exhaustive-deps
  const colorOf = (id: number) => col.get(id) || OTHER;
  // 色のついた項目は、今の範囲の大きい順に並べる（色はそのまま）
  const ids = useMemo(() => {
    if (!data) return [];
    return [...col.keys()].filter((id) => col.get(id) !== OTHER && data.kidsH.has(id))
      .sort((a, b) => sumAt(data.kidsH.get(b)!, hIdx)[mi] - sumAt(data.kidsH.get(a)!, hIdx)[mi]);
  }, [col, data, hIdx, mi]);

  const hlOk = hl != null && !!data?.kidsH.has(hl) ? hl : null;
  const setHl = (id: number | null) => { setHlRaw(id); setDp(id != null && data ? [[data.CL, id]] : null); };

  const hk = data && hlOk != null ? { H: data.kidsH.get(hlOk)!, D: data.kidsD.get(hlOk) } : null;
  const zeros = useMemo(() => ds.dates.map((): Cell => [0, 0, 0, 0]), [ds]);
  const serH = data ? (hk ? hk.H : data.byH) : [];
  const serD = data ? (hk ? hk.D || zeros : data.byD) : [];

  // ---- 積み上げの段とグラフ（option は作り直しを減らす）
  const segsOf = (get: (id: number) => number[], total: number[]): Seg[] => {
    if (!data || !kidsOK) return [{ id: null, name: '', color: '#338ced', values: total, dim: false }];
    let order = ids.slice();
    if (hlOk != null && order.includes(hlOk)) order = [hlOk, ...order.filter((x) => x !== hlOk)];
    const segs: Seg[] = order.map((id) => ({ id, name: ds.levels[data.CL][id][0], color: colorOf(id), values: get(id), dim: hlOk != null && hlOk !== id }));
    const rest = total.map((t, i) => Math.max(0, t - segs.reduce((a, s) => a + s.values[i], 0)));
    if (rest.some((x) => x > 0)) segs.push({ id: null, name: 'その他', color: OTHER, values: rest, dim: hlOk != null && ids.includes(hlOk) });
    return segs;
  };
  // 縦軸の目盛り（金額は千円、数量は点）
  const yAxis = mi ? { fmt: (x: number) => (x / 1000).toLocaleString(), unit: '千円' } : { fmt: (x: number) => x.toLocaleString(), unit: '点' };
  const dragH = drag?.k === 'h' ? ([drag.lo, drag.hi] as [number, number]) : null;
  const dragD = drag?.k === 'd' ? ([drag.lo, drag.hi] as [number, number]) : null;
  const optH = useMemo(() => (data ? barLineOption({
    labels: ds.hours.map(String), segs: segsOf((id) => data.kidsH.get(id)!.map((x) => x[mi]), data.byH.map((x) => x[mi])),
    sel: hSel, ox, drag: dragH, line, lineVals: serH.map((x) => x[mi]), rateCells: serH, fmt, axis: yAxis,
  }) : null), [data, hSel, dragH?.[0], dragH?.[1], line, hlOk, ids, mi, v.unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const dLab = (n: number) => ds.dates[dIdx[n]].label.replace(/\(.\)/, '');
  const one = dSelN.size === 1 ? [...dSelN][0] : -1;
  const step = dIdx.length > 20 ? 7 : dIdx.length > 10 ? 2 : 1;
  const dTick = (n: number) => (n === one ? dLab(n) : one >= 0 && Math.abs(n - one) <= (step > 2 ? 2 : 1) ? '' : n % step === 0 ? dLab(n) : '');
  const optD = useMemo(() => (data && dIdx.length > 1 ? barLineOption({
    labels: dIdx.map((_, n) => dLab(n)), tickLabel: dTick,
    segs: segsOf((id) => dIdx.map((k) => (data.kidsD.get(id)?.[k][mi]) || 0), dIdx.map((k) => data.byD[k][mi])),
    sel: dSelN, drag: dragD, line, lineVals: dIdx.map((k) => serD[k][mi]), rateCells: dIdx.map((k) => serD[k]), fmt, axis: yAxis,
  }) : null), [data, dSelN, dragD?.[0], dragD?.[1], line, hlOk, ids, mi, v.unit]); // eslint-disable-line react-hooks/exhaustive-deps

  // 見出しの ‹：見出しの項目の移動だけを戻す（端末の「戻る」でも同じように戻る）
  const back = () => {
    if (!stack.length) return;
    const n = stack[stack.length - 1];
    setStack(stack.slice(0, -1)); setSc({ ...sc, node: n }); setOrig({ ...orig, node: n }); setHlRaw(null); setDp(null); setSibOpen(false);
  };
  useBack(stack.length, back, BACK.inPage);
  const titleId = useId();
  useHintOnce('cs');
  if (!data) {
    return (
      <Shell titleId={titleId} title={<b id={titleId}>{nodeName(ds, sc.node)}</b>} sub="" onClose={onClose}>
        {q.error ? <p className="err">集計できませんでした：{q.error}</p> : <p className="mut">集計中…</p>}
      </Shell>
    );
  }

  const c = hk ? sumAt(hk.H, hIdx) : data.cell;
  const name = nodeName(ds, sc.node);
  const hlName = hlOk != null ? ds.levels[data.CL][hlOk][0] : '';

  // ---- 移動（見出しの ‹ は、見出しの項目の移動だけを戻す）
  const goTo = (n: Node, msg?: string) => {
    setStack((s) => [...s, sc.node]); setSc({ ...sc, node: n }); setOrig({ ...orig, node: n }); setHlRaw(null); setDp(null); setSibOpen(false);
    if (msg) toast(`${msg}へ（‹で戻る）`);
  };

  // ---- 範囲：なぞる＝絞る、タップ＝読み出すだけ（「この時間に絞る」で絞れる）
  const has = (x: Cell | undefined) => !!x && (x[0] !== 0 || x[1] !== 0);
  const narrow = (k: 'h' | 'd', lo: number, hi: number) => {
    const val = (i: number) => (k === 'h' ? data.byH[i] : data.byD[dIdx[i]]);
    while (lo <= hi && !has(val(lo))) lo++;
    while (hi >= lo && !has(val(hi))) hi--;
    if (lo > hi) { toast('売上のない範囲です'); setDrag(null); return; }
    if (k === 'h') { const hs = ds.hours.slice(lo, hi + 1); setSc({ ...sc, hours: hs }); toast(`${hLabel(hs, ds.hours)}に絞りました（「元のマスに戻す」で戻せます）`); }
    else { const d = dIdx.slice(lo, hi + 1); setSc({ ...sc, dates: d }); toast(`${dText(ds, d)}に絞りました（「元のマスに戻す」で戻せます）`); }
  };
  const picker = (k: 'h' | 'd') => (lo: number, hi: number, ph: PickPhase) => {
    if (ph === 'move') { setDrag({ k, lo, hi }); return; }
    if (ph === 'cancel') { setDrag(null); return; }
    if (ph === 'tap') { setDrag((d) => (d?.peek && d.k === k && d.lo === lo ? null : { k, lo, hi, peek: true })); return; }
    narrow(k, lo, hi);
  };

  // ---- 読み出し（なぞっている・タップした棒があればその範囲）
  const cumTo = (vals: number[], end: number) => { const T = vals.reduce((a, b) => a + b, 0); let a = 0; vals.forEach((x, i) => { if (i <= end) a += x; }); return T ? ` ・累積${((a / T) * 100).toFixed(a / T < 0.1 ? 1 : 0)}%` : ''; };
  const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const hLab = (lo: number, hi: number) => (lo === hi ? hn(ds.hours[lo]) : hourLabel(ds.hours[lo], ds.hours[hi]));
  const rdH = dragH
    ? { c: sumAt(serH, range(dragH[0], dragH[1])), t: hLab(dragH[0], dragH[1]) + cumTo(serH.map((x) => x[mi]), dragH[1]) }
    : { c: sumAt(serH, hIdx), t: hLabel(dsc.hours, ds.hours) + (hk ? '・' + hlName : '') };
  const rdD = dragD
    ? { c: sumAt(serD, range(dragD[0], dragD[1]).map((n) => dIdx[n])), t: (dragD[0] === dragD[1] ? ds.dates[dIdx[dragD[0]]].label : `${dLab(dragD[0])}〜${dLab(dragD[1])}`) + cumTo(dIdx.map((k) => serD[k][mi]), dragD[1]) }
    : { c: sumAt(serD, dsc.dates), t: dText(ds, dsc.dates) + (hk ? '・' + hlName : '') };

  // ---- ツリーマップ（なぞっている・タップした範囲があればその範囲）
  const tmItems: TmItem[] = (() => {
    if (!kidsOK) return [];
    let pick: (id: number) => number;
    if (dragH) pick = (id) => sumAt(data.kidsH.get(id)!, range(dragH[0], dragH[1]))[mi];
    else if (dragD) pick = (id) => { const D = data.kidsD.get(id); return D ? sumAt(D, range(dragD[0], dragD[1]).map((n) => dIdx[n]))[mi] : 0; };
    else pick = (id) => sumAt(data.kidsH.get(id)!, hIdx)[mi];
    let items = [...data.kidsH.keys()].map((id) => ({ id: id as number | null, name: ds.levels[data.CL][id][0], v: Math.max(0, pick(id)), color: colorOf(id) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    if (items.length > 12) { const r = items.slice(12).reduce((a, b) => a + b.v, 0); items = [...items.slice(0, 12), { id: null, name: `他 ${items.length - 12}件`, v: r, color: OTHER }]; }
    return items;
  })();
  const tmLabel = dragH ? rdH.t.split(' ・')[0] : dragD ? rdD.t.split(' ・')[0] : '上の範囲';

  // ---- KPI
  const sh = (a: Cell, b: Cell) => (b[1] ? ((a[1] / b[1]) * 100).toFixed(a[1] / b[1] < 0.01 ? 2 : 1) + '%' : '—');
  const r = discRate(c);
  const kp: [string, ReactNode][] = [
    ['金額', money(c[1], v.unit)], ['数量', <>{fmtInt(c[0])}<small>点</small></>], ['単価', c[0] ? <>{fmtInt(c[1] / c[0])}<small>円</small></> : '—'],
    ['値引', <>{money(c[2] ? -c[2] : 0, v.unit)}<small>{r != null ? ` ${(r * 100).toFixed(1)}%` : ''}</small></>],
  ];
  if (hk) kp.push([`${nodeName(ds, dsc.node)}内の比率`, sh(c, data.cell)]);
  else if (dsc.node[0] > 0) kp.push([`${nodeName(ds, parentOf(ds, dsc.node))}内の比率`, sh(c, data.parT)]);
  if (hk || dsc.node[0] >= 0) kp.push(['全体比', sh(c, data.allT)]);
  const span = kp.length % 3 ? 3 - (kp.length % 3) + 1 : 1;

  // ---- 表と範囲がずれたとき：表に反映／表で開く
  const moved = !sameArr(sc.hours, orig.hours) || !sameArr(sc.dates, orig.dates);
  const diff = moved && (!sameArr(sc.hours, tableHours) || !sameArr(sc.dates, pdates));
  const keyMoved = !sameNode(sc.node, init.node);
  const apply = () => {
    const n = sc.node;
    const path = n[0] < 0 ? [] : n[0] < 3 ? chainOf(ds, n[0], n[1]) : chainOf(ds, 2, ds.levels[3][n[1]][1]);
    const all = sameArr(sc.hours, ds.hours);
    const d = sc.dates;
    const per = sameArr(d, pdates) ? {} : d.length === 1 ? { period: `d:${d[0]}` } : { period: 'custom', from: d[0], to: d[d.length - 1] };
    (onExit ?? onClose)();
    changeView('表で開きました', () => set({ path, flat: null, h1: all ? null : sc.hours[0], h2: all ? null : sc.hours[sc.hours.length - 1], ...per, ...(sc.store !== v.store ? { store: sc.store } : {}) }));
  };

  const title = (
    <span className="cst" id={titleId}>
      {ancestors(ds, sc.node).map((a) => (
        <span key={nodeKey(a)}><button className="up" onClick={() => goTo(a, nodeName(ds, a))}>{nodeName(ds, a)}</button><i className="sep">›</i></span>
      ))}
      <button className="cur" onClick={() => setSibOpen(!sibOpen)} disabled={sc.node[0] < 0} aria-haspopup="listbox" aria-expanded={sibOpen}>
        {name}{sc.node[0] >= 0 && <i aria-hidden="true"> ▾</i>}
      </button>
      {hk && <em className="hln"><i style={{ background: isB ? 'var(--gb1)' : colorOf(hlOk!) }} />{hlName}</em>}
    </span>
  );
  const sub = (
    <>
      {sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・{dText(ds, sc.dates)}・{hLabel(sc.hours, ds.hours)}
      {moved && <button className="rs" onClick={() => setSc({ ...orig, node: sc.node })}>元のマスに戻す</button>}
    </>
  );
  const peekBtn = (k: 'h' | 'd') => (drag?.peek && drag.k === k
    ? <button className="nar" onClick={() => narrow(k, drag.lo, drag.hi)}>この{k === 'h' ? '時間' : '日'}に絞る</button> : null);

  const foot = diff || keyMoved ? (
    <div className="csf"><span><b>{diff ? '表と範囲が違います' : name}</b>{diff ? `${dText(ds, sc.dates)}・${hLabel(sc.hours, ds.hours)}` : 'を表で見る'}</span>
      <button className="ok" onClick={apply}>{keyMoved ? '表で開く' : '表に反映'}</button></div>
  ) : null;
  const sibPanel = sibOpen && (
    <div className="sibp" role="listbox" aria-label={`同じ${LV[sc.node[0]]}`}>
      <p>同じ{LV[sc.node[0]]}に切り替え（今の範囲の{mi ? '金額' : '数量'}）</p>
      {!sibQ.data ? <p className="mut">集計中…</p> : (() => { const T = sibQ.data.reduce((a, b) => a + b.v, 0); return sibQ.data.map((s) => (
        <button key={s.id} role="option" aria-selected={s.id === sc.node[1]} disabled={!s.v || s.id === sc.node[1]} onClick={() => goTo([sc.node[0], s.id])}>
          <span>{ds.levels[sc.node[0]][s.id][0]}</span><b>{fmt(s.v)}</b><em>{T ? ((s.v / T) * 100).toFixed(s.v / T < 0.1 ? 1 : 0) + '%' : ''}</em>
        </button>)); })()}
    </div>
  );

  // ---- B（試し中）：1つのグラフは1つの問いに答える。時間帯・内訳・日別を切り替え、棒は一色、目盛りは1つ
  if (isB) {
    const kids = kidsOK ? [...data.kidsH.entries()].map(([id, H]) => ({ id, name: ds.levels[data.CL][id][0], v: Math.max(0, sumAt(H, hIdx)[mi]), H })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v) : [];
    const kTot = kids.reduce((a, x) => a + x.v, 0);
    const hasD = dIdx.length > 1;
    const hasT = weeks.length >= 2;
    const vw: GView = (view === 'k' && !kids.length) || (view === 'd' && !hasD) || (view === 't' && !hasT) ? 'h' : view;
    const tabs = ([['h', '時間帯'], ['k', '内訳'], ['d', '日別'], ['t', '推移']] as [GView, string][]).filter(([k]) => k === 'h' || (k === 'k' ? kids.length > 0 : k === 'd' ? hasD : hasT));
    const cap = (x: number) => (mi ? (x / 1000).toLocaleString(undefined, { maximumFractionDigits: x >= 100000 ? 0 : 1 }) : Math.round(x).toLocaleString());
    const peekOf = (k: 'h' | 'd') => (drag?.peek && drag.k === k ? drag.lo : null);
    const setPeek = (k: 'h' | 'd') => (i: number | null) => setDrag(i == null ? null : { k, lo: i, hi: i, peek: true });
    const hv = serH.map((x) => Math.max(0, x[mi]));
    const r5 = reach(hv, 0.5), r8 = reach(hv, 0.8);
    let pkH = -1; hv.forEach((x, i) => { if (x > 0 && (pkH < 0 || x > hv[pkH])) pkH = i; });
    const dv = dIdx.map((k) => Math.max(0, serD[k][mi]));
    const dOn = dv.filter((x) => x > 0).length;
    let pkD = -1; dv.forEach((x, i) => { if (x > 0 && (pkD < 0 || x > dv[pkD])) pkD = i; });
    const wd = (n: number) => { const w = new Date(ds.dates[dIdx[n]].ymd.replace(/\//g, '-') + 'T00:00:00').getDay(); return w === 6 ? 'sa' as const : w === 0 ? 'su' as const : '' as const; };
    // 選んでいる範囲（なぞって絞った・表で時間帯を絞っている）の売上を、グラフのすぐ上に出す
    const hAll = sumAt(serH, ds.hours.map((_, i) => i)), hIn = sumAt(serH, hIdx);
    const hPart = hIdx.length < ds.hours.length, hMoved = !sameArr(sc.hours, orig.hours);
    const dAll = sumAt(serD, dIdx), dIn = sumAt(serD, dsc.dates);
    const dPart = dsc.dates.length < dIdx.length, dMoved = !sameArr(sc.dates, orig.dates);
    const pctOf = (a: Cell, b: Cell) => (b[mi] ? `${((a[mi] / b[mi]) * 100).toFixed(a[mi] / b[mi] < 0.1 ? 1 : 0)}%` : '—');
    const hlChip = hk && (
      <div className="hlb"><i className="gbsw" /><b>{hlName}</b>の分を重ねています
        <button onClick={() => goTo([data.CL, hlOk!], hlName)}>中へ ›</button>
        <button onClick={() => setHl(null)}>解除</button></div>
    );
    return (
      <Shell titleId={titleId} title={title} sub={sub} onClose={onClose} onBack={stack.length ? back : undefined} busy={stale} foot={foot}>
        {q.error && <p className="err">集計できませんでした：{q.error}</p>}
        {sibPanel}
        <p className="gbk"><b>{money(c[1], v.unit)}</b>・{fmtInt(c[0])}点{c[0] ? `・単価${fmtInt(c[1] / c[0])}円` : ''}・値引{rateTxt(c)}{hk ? `・${name}の${sh(c, data.cell)}` : dsc.node[0] >= 0 ? `・全体の${sh(c, data.allT)}` : ''}</p>
        {tabs.length > 1 && (
          <div className="gbt" role="tablist" aria-label="グラフ">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={vw === k} onClick={() => { setDrag(null); setView(k); }}>{l}</button>)}</div>
        )}

        {vw === 'h' && (
          <>
            <section className="ch gb">
              <h4>何時に売れるか<small>{dText(ds, dsc.dates)}・{mi ? '金額' : '数量'}</small></h4>
              {hlChip}
              {dragH ? <Readout c={rdH.c} t={rdH.t} unit={v.unit} extra={peekBtn('h')} />
                : hPart ? <p className="gbs sel"><span><b>{hLabel(dsc.hours, ds.hours)}</b>の売上　<b>{money(hIn[1], v.unit)}</b>・{fmtInt(hIn[0])}点・1日の{pctOf(hIn, hAll)}</span>{hMoved && <button className="rs" onClick={() => setSc({ ...sc, hours: orig.hours })}>元に戻す</button>}</p>
                : <p className="gbs">{pkH >= 0 ? <>いちばん売れる <b>{hn(ds.hours[pkH])}</b>{r5 != null && <>・半分に届く <b>{hn(ds.hours[r5])}</b></>}{r8 != null && <>・8割 <b>{hn(ds.hours[r8])}</b></>}</> : '売上がありません'}</p>}
              <Bars n={ds.hours.length} value={(i) => data.byH[i][mi]} over={hk ? (i) => hk.H[i][mi] : undefined} on={(i) => hSel.has(i)}
                tick={(i) => (i % 2 ? '' : String(ds.hours[i] >= 24 ? ds.hours[i] - 24 : ds.hours[i]))} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
                peek={peekOf('h')} onPeek={setPeek('h')} onNarrow={(lo, hi) => narrow('h', lo, hi)} onRange={(r) => setDrag(r ? { k: 'h', lo: r[0], hi: r[1] } : null)} label="時間ごとの売上（左右の矢印で読む）" />
              <ShareTable keys={ds.hours.map((_, i) => i)} label={(i) => ds.hours[i] + '時'} src={serH} sel={hSel} ox={ox} mi={mi} unit={v.unit} onPick={(i) => narrow('h', i, i)} />
            </section>
            {kids.length > 1 && (
              <section className="ch gb">
                <h4>どれが早く売れるか<small>{LV[data.CL]}・{mi ? '金額' : '数量'}の多い順</small></h4>
                <HeatRows hours={ds.hours} hl={hlOk} onPick={(id) => setHl(hlOk === id ? null : id)}
                  amount={(x) => money(x, v.unit)}
                  expand={data.CL < 3 ? (id) => <HeatDrill node={[data.CL, id]} sc={dsc} cond={cond} mi={mi} amount={(x) => money(x, v.unit)} /> : undefined}
                  rows={kids.slice(0, 12).map((x) => { const a = x.H.map((z) => z[mi]); const h5 = reach(a.map((z) => Math.max(0, z)), 0.5); return { id: x.id, name: x.name, vals: a, q: x.H.map((z) => z[0]), a: x.H.map((z) => z[1]), half: h5 != null ? `${ds.hours[h5] >= 24 ? '翌' + (ds.hours[h5] - 24) : ds.hours[h5]}時台` : '—' }; })}
                  note={kids.length > 12 ? `。上位12件（全${kids.length}件は「内訳」に）` : ''} />
              </section>
            )}
            {sc.node[0] === 3 && onStockout && (
              <div className="sobtn"><button onClick={() => onStockout(sc.node[1], sc.store >= 0 ? sc.store : null, sc.dates.length === 1 ? sc.dates[0] : null)}>最後に売れた時刻の日別推移（売り切れの疑い）</button></div>
            )}
          </>
        )}

        {vw === 'k' && (
          <section className="ch gb">
            <h4>何が売れているか<small>{LV[data.CL]} {kids.length}件・{hLabel(dsc.hours, ds.hours)}</small></h4>
            <RankBars rows={kids} total={kTot} amount={fmt} onPick={(id, nm) => goTo([data.CL, id], nm)} />
          </section>
        )}

        {vw === 'd' && (
          <section className="ch gb">
            <h4>どの日に売れたか<small>{hLabel(dsc.hours, ds.hours)}・{mi ? '金額' : '数量'}</small></h4>
            {hlChip}
            {dragD ? <Readout c={rdD.c} t={rdD.t} unit={v.unit} extra={peekBtn('d')} />
              : dPart ? <p className="gbs sel"><span><b>{dText(ds, dsc.dates)}</b>の売上　<b>{money(dIn[1], v.unit)}</b>・{fmtInt(dIn[0])}点・期間の{pctOf(dIn, dAll)}</span>{dMoved && <button className="rs" onClick={() => setSc({ ...sc, dates: orig.dates })}>元に戻す</button>}</p>
              : <p className="gbs">{pkD >= 0 ? <>いちばん売れた日 <b>{ds.dates[dIdx[pkD]].label}</b>・1日平均 <b>{fmt(dv.reduce((a, x) => a + x, 0) / Math.max(1, dOn))}</b></> : '売上がありません'}</p>}
            <Bars n={dIdx.length} value={(n) => data.byD[dIdx[n]][mi]} over={hk ? (n) => (hk.D?.[dIdx[n]]?.[mi]) || 0 : undefined} on={(n) => dSelN.has(n)}
              tick={dTick} mark={wd} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
              peek={peekOf('d')} onPeek={setPeek('d')} onNarrow={(lo, hi) => narrow('d', lo, hi)} onRange={(r) => setDrag(r ? { k: 'd', lo: r[0], hi: r[1] } : null)} label="日ごとの売上（左右の矢印で読む）" />
            <p className="gbn"><span className="wk" aria-hidden="true"><i className="sa" />土<i className="su" />日</span></p>
            <ShareTable keys={dIdx} label={(k) => ds.dates[k].label} src={serD} sel={new Set(dsc.dates)} mi={mi} unit={v.unit} onPick={(k) => { const n = dIdx.indexOf(k); narrow('d', n, n); }} />
            <div className="sobtn">
              {onMatrix && <button onClick={() => onMatrix({ ...sc, dates: pdates, hours: tableHours })}>日×時間帯の表</button>}
            </div>
          </section>
        )}

        {vw === 't' && (() => {
          const t = tq.data;
          if (!t) return <section className="ch gb">{tq.error ? <p className="err">集計できませんでした：{tq.error}</p> : <p className="mut">集計中…</p>}</section>;
          // 前の週と比べるのは、両方の週に記録のある（店×曜日）だけ。欠けのある週は数を出し、「続けて」もそこで止める（lib/trend.ts）
          const last = weeks.length - 1, lp = t.pair(last), m = moveOf(t.tot, t.ok, lp?.tot);
          const gap = !t.ok[last] || !t.ok[last - 1];
          const cov = (i: number) => (t.full === 7 ? `記録のある日 ${t.have[i]}/7` : `記録のある店×日 ${t.have[i]}/${t.full}`);
          const share = mvKind === 'share';
          // 構成比を出せない：そろう分の全体が 0 以下、または中にマイナス（返品などで差し引きマイナス）の項目がある
          const noShare = !lp || lp.neg || lp.tot[0] <= 0 || lp.tot[1] <= 0;
          const pt = (x: number) => (Math.abs(x) * 100).toFixed(1);
          const sg = (x: number) => (x > 0 ? '＋' : x < 0 ? '−' : '±');
          const rows = sc.node[0] < 3 ? [...t.kids.entries()].flatMap(([id, w0]) => {
            if (!ds.levels[data.CL][id]) return [];
            if (!lp || (share && noShare)) return [];
            const [p0, p1] = lp.kid(id);
            const sw = share ? shareOf(w0, t.tot, t.neg) : null;
            const w = sw ? sw.map((x) => x ?? 0) : w0;
            const mv = sw ? moveOf(w, sw.map((x, i) => x != null && t.ok[i]), [p0 / lp.tot[0], p1 / lp.tot[1]]) : moveOf(w, t.ok, [p0, p1]);
            if (!mv || (share && Math.abs(mv.diff) < 0.0005)) return []; // 構成比は 0.05 ポイントに満たない動きを「動きなし」とする
            const nm = ds.levels[data.CL][id][0];
            return [share
              ? { id, name: nm, w, m: mv, main: <b className={'mv ' + (mv.diff > 0 ? 'up' : 'dn')}>{sg(mv.diff)}{pt(mv.diff)}pt</b>, sub: `いま ${pt(mv.cur)}%`, say: `構成比 ${pt(mv.cur)}%、前の週より${sg(mv.diff)}${pt(mv.diff)}ポイント` }
              : { id, name: nm, w, m: mv, main: <Rate m={mv} />, sub: `${sg(mv.diff)}${fmt(Math.abs(mv.diff))}`, say: `前の週より${sg(mv.diff)}${fmt(Math.abs(mv.diff))}` }];
          }) : [];
          const ups = rows.filter((x) => x.m.diff > 0).sort((a, b) => b.m.diff - a.m.diff), dns = rows.filter((x) => x.m.diff < 0).sort((a, b) => a.m.diff - b.m.diff);
          const list = mvTab === 'up' ? ups : dns;
          const pk = wPeek != null && wPeek <= last ? wPeek : null;
          const pm = pk != null && pk > 0 ? moveOf(t.tot.slice(0, pk + 1), t.ok.slice(0, pk + 1), t.pair(pk)?.tot) : null;
          const pgap = pk != null && pk > 0 && (!t.ok[pk] || !t.ok[pk - 1]);
          const run = (n: number, up: boolean) => (Math.abs(n) >= 2 ? `（${Math.abs(n)}週続けて${up ? '伸びている' : '下がっている'}）` : '');
          return (
            <>
              <section className="ch gb">
                <h4>{name}は伸びているか<small>週ごと（7日）・{mi ? '金額' : '数量'}</small></h4>
                {pk != null
                  ? <p className="gbs"><b>{weekLabel(weeks[pk])}</b>　{fmt(t.tot[pk])}{!t.ok[pk] && <small>（{cov(pk)}）</small>}{pm && <>・前の週より <Rate m={pm} />{pgap && <small>（そろう分で比較）</small>}</>}</p>
                  : <p className="gbs">直近の週（{weekLabel(weeks[last])}）<b>{fmt(t.tot[last])}</b>{!t.ok[last] && <small>（{cov(last)}）</small>}{m && <>・前の週より <Rate m={m} />{gap && <small>（そろう分で比較）</small>}{run(m.streak, m.diff > 0)}</>}</p>}
                <Bars n={weeks.length} value={(i) => t.tot[i]} on={(i) => t.ok[i]} tick={(i) => weekLabel(weeks[i], true)} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
                  peek={pk} onPeek={setWPeek} onNarrow={(_lo, hi) => setWPeek(hi)} label="週ごとの売上（左右の矢印で読む）" />
                <p className="gbn">{hLabel(dsc.hours, ds.hours)}・週の名前は最初の日・{weeks.length}週（7日に満たない最初の週は入れていません）{t.ok.some((x) => !x) && '・うすい棒＝記録の無い日がある週（休みなど。棒はある分の合計。前の週との比は、両方の週にそろう分だけで出す）'}</p>
              </section>
              {sc.node[0] < 3 && t.kids.size > 1 && (
                <section className="ch gb">
                  <h4>何が伸びて、何が下がっているか<small>{LV[data.CL]}・直近の週と前の週</small></h4>
                  <div className="gbq" role="group" aria-label="比べ方">
                    <button aria-pressed={!share} onClick={() => setMvKind('amt')}>売上の差</button>
                    <button aria-pressed={share} onClick={() => setMvKind('share')}>構成比の差</button>
                    <span>{share ? `${name}の中での割合。全体の増減に左右されない` : `${mi ? '金額' : '数量'}そのものの増減`}</span>
                  </div>
                  <div className="gbt" role="tablist" aria-label="動き">
                    <button role="tab" aria-selected={mvTab === 'up'} onClick={() => setMvTab('up')}>伸びている {ups.length}</button>
                    <button role="tab" aria-selected={mvTab === 'dn'} onClick={() => setMvTab('dn')}>下がっている {dns.length}</button>
                  </div>
                  {gap && lp && <p className="gbn">記録の無い日（休みなど）があるため、直近の週と前の週は、両方にそろう分（店×曜日 {lp.n}/{t.full}）だけで比べています。</p>}
                  {share && noShare
                    ? <p className="mut gbe">構成比は出していません（算出対象外）：直近の週か前の週に、差し引きでマイナスになる項目（返品など）があり、割合として読めないためです。「売上の差」は見られます。</p>
                    : list.length ? <MoveList rows={list} onPick={(id, nm) => goTo([data.CL, id], nm)} /> : <p className="mut gbe">{mvTab === 'up' ? '前の週より伸びたものはありません' : '前の週より下がったものはありません'}</p>}
                </section>
              )}
            </>
          );
        })()}
      </Shell>
    );
  }

  return (
    <Shell titleId={titleId} title={title} sub={sub} onClose={onClose} onBack={stack.length ? back : undefined} busy={stale} foot={foot}>
      {q.error && <p className="err">集計できませんでした：{q.error}</p>}
      {sibPanel}
      <Toc deps={[kidsOK, !!optD]} />
      <div className="kp">{kp.map(([l, x], i) => <div key={l} style={i === kp.length - 1 && span > 1 ? { gridColumn: `span ${span}` } : undefined}><span>{l}</span><b>{x}</b></div>)}</div>

      {kidsOK && (
        <section className="ch" data-toc="内訳">
          <h4>内訳（{LV[data.CL]}）<small>{tmLabel}・{mi ? '金額' : '数量'}</small></h4>
          {hk && (
            <div className="hlb"><i style={{ background: colorOf(hlOk!) }} /><b>{hlName}</b>を選択中
              <button onClick={() => goTo([data.CL, hlOk!], hlName)}>中へ ›</button>
              <button onClick={() => setHl(null)}>解除</button></div>
          )}
          <Treemap items={tmItems} hl={hlOk} onTap={(id) => setHl(hlOk === id ? null : id)} fmt={fmt} />
        </section>
      )}

      <section className="ch" data-toc="時間別">
        <h4>時間別
          <span className="lnt">
            <button aria-pressed={line === 'cum'} onClick={() => setLine('cum')}>累積</button>
            <button aria-pressed={line === 'disc'} className="d" onClick={() => setLine('disc')}>値引率</button>
          </span>
          <small>{dText(ds, dsc.dates)}</small>
        </h4>
        <Readout c={rdH.c} t={rdH.t} unit={v.unit} extra={peekBtn('h')} />
        {optH && <EChart option={optH} height={210} pick={picker('h')} />}
        <ShareTable keys={ds.hours.map((_, i) => i)} label={(i) => ds.hours[i] + '時'} src={serH} sel={hSel} ox={ox} mi={mi} unit={v.unit}
          onPick={(i) => narrow('h', i, i)} />
      </section>

      {kidsOK && (
        <KidsTime ds={ds} data={data} ids={ids} color={colorOf} hl={hlOk} setHl={setHl} mi={mi} ox={ox} line={line} setLine={setLine}
          sc={dsc} ex={cond} fmt={fmt} dp={dp} setDp={setDp} />
      )}

      {optD && (
        <section className="ch" data-toc="日別">
          <h4>日別<small>{hLabel(dsc.hours, ds.hours)}</small></h4>
          <Readout c={rdD.c} t={rdD.t} unit={v.unit} extra={peekBtn('d')} />
          <EChart option={optD} height={190} pick={picker('d')} />
          <ShareTable keys={dIdx} label={(k) => ds.dates[k].label} src={serD} sel={new Set(dsc.dates)} mi={mi} unit={v.unit}
            onPick={(k) => { const n = dIdx.indexOf(k); narrow('d', n, n); }} />
        </section>
      )}
      <div className="sobtn">
        {onMatrix && <button onClick={() => onMatrix({ ...sc, dates: pdates, hours: tableHours })}>日×時間帯の表</button>}
      </div>
      {sc.node[0] === 3 && onStockout && (
        <div className="sobtn"><button onClick={() => onStockout(sc.node[1], sc.store >= 0 ? sc.store : null, sc.dates.length === 1 ? sc.dates[0] : null)}>最後に売れた時刻の日別推移（売り切れの疑い）</button></div>
      )}
      <p className="hint">{DISC_DEF}<br />{line === 'disc' ? '黄色の線は値引率（右の目盛り）。' : 'オレンジの線は累積構成比（左から足して右端で100%）。'}棒をタップ → その数字を読む。横になぞる → パネル全体をその範囲に絞る。薄い棒は表の絞り込みの外</p>
    </Shell>
  );
}

function Readout({ c, t, unit, extra }: { c: Cell; t: string; unit: 'k' | 'y'; extra?: ReactNode }) {
  return (
    <div className="rd" aria-live="polite">
      <span>{money(c[1], unit)}<small>{fmtInt(c[0])}点{c[0] ? '・単価' + fmtInt(c[1] / c[0]) + '円' : ''}</small><small>{t}</small></span>
      {extra}
    </div>
  );
}


/** グラフの下の表：金額・点数・構成比・累積構成比 */
function ShareTable({ keys, label, src, sel, ox, mi, unit, onPick }: {
  keys: number[]; label: (k: number) => string; src: Cell[]; sel: Set<number>; ox?: (k: number) => boolean; mi: number; unit: 'k' | 'y'; onPick: (k: number) => void;
}) {
  const T = keys.reduce((a, k) => a + (src[k]?.[mi] || 0), 0);
  if (!T) return null;
  let run = 0;
  return (
    <details className="ctd">
      <summary>表で見る（構成比・累積構成比）</summary>
      <table className="ctb">
        <thead><tr><th /><th>金額</th><th>点数</th><th>構成比</th><th>累積</th></tr></thead>
        <tbody>
          {keys.map((k) => {
            const x = src[k]; run += x[mi];
            const z = !x[0] && !x[1];
            return (
              <tr key={k} className={(sel.has(k) ? 'on' : '') + (ox?.(k) ? ' ox' : '') + (z ? ' zr' : '')} {...(z ? {} : tapRow(() => onPick(k)))}>
                <th>{label(k)}</th><td>{money(x[1], unit)}</td><td>{fmtInt(x[0])}</td><td>{((x[mi] / T) * 100).toFixed(1)}%</td>
                <td className="cu"><span style={{ width: `${((run / T) * 100).toFixed(1)}%` }} />{((run / T) * 100).toFixed(1)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

/** パネルの目次：縦に長いので、見出しへ飛べるチップを上に固定。いま見ている区切りに印 */
function Toc({ deps }: { deps: unknown[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<string[]>([]);
  const [cur, setCur] = useState('');
  const lock = useRef(0);
  useEffect(() => {
    const box = ref.current?.closest('.shb');
    if (!box) return;
    // 通常の画面（.pg）では枠の中ではなく画面全体がスクロールするので、見えているかは画面で見る
    const page = !!box.closest('.pg');
    const secs = [...box.querySelectorAll<HTMLElement>('[data-toc]')];
    setItems(secs.map((x) => x.dataset.toc!));
    const io = new IntersectionObserver((es) => {
      const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis && Date.now() > lock.current) setCur((vis.target as HTMLElement).dataset.toc!);
    }, { root: page ? null : box, rootMargin: '0px 0px -60% 0px' });
    secs.forEach((x) => io.observe(x));
    return () => io.disconnect();
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (t: string) => {
    const box = ref.current?.closest('.shb'), el = box?.querySelector<HTMLElement>(`[data-toc="${t}"]`);
    if (!box || !el) return;
    setCur(t); lock.current = Date.now() + 1200; // 押したチップを選んだ形に（送っている間とすぐ後は、見えている所で上書きしない。いちばん下の項目は上まで送れないことがあるので）
    const off = (ref.current?.offsetHeight || 0) + 8;
    if (box.closest('.pg')) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - off, behavior: 'smooth' });
    else box.scrollTo({ top: el.offsetTop - off, behavior: 'smooth' });
  };
  if (items.length < 2) return <div ref={ref} />;
  return (
    <div className="toc" ref={ref} aria-label="パネルの目次">
      {items.map((t) => <button key={t} aria-current={cur === t ? 'true' : undefined} onClick={() => go(t)}>{t}</button>)}
    </div>
  );
}
