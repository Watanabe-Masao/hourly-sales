// グラフの画面：下の「グラフ」か、表のマスをタップすると開く。
// 時間帯・内訳・日別・推移を切り替えて見る（1つのグラフは1つの問いに答える。棒は一色、目盛りは1つ）
//
// 決まり（レビューで決めたこと）
//  ・範囲を変えるのは「なぞる」か「絞るボタン」だけ。タップは読み出すだけ。変えたら必ず戻せる
//  ・問い合わせは useSql で（古い応答を捨てる・読み込み中・失敗）
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSql } from '../../data/useSql';
import { useApp, useCond, LV } from '../../state/store';
import { type Cell } from '../../lib/agg';
import { money, fmtInt, fmtQty } from '../../lib/fmt';
const fmtQ = fmtQty;
import {
  ancestors, nodeName, panelSql, parentOf, sameArr, sameNode, shapePanel, siblings, siblingSql, sumAt,
  type Node, type PanelData, type Row, type Scope,
} from '../../lib/scope';
import { Shell } from '../Shell';
import { hLabel, hourLabel, hn } from '../../lib/period';
import { sameSpec, sameTarget, selLabel, selSpan, type DateSelection } from '../../lib/datesel';
import { chainOf } from '../SalesTable';
import { toast, changeView } from '../toast';
import { tapRow } from '../a11y';
import { useHintOnce } from '../hint';
import { useBack } from '../useBack';
import { BACK } from '../../lib/back';
import { Bars, HeatRows, MoveList, RankBars, Rate } from './GraphB';
import { HeatDrill, discRow, halfOf } from './HeatDrill';
import { hasNeg, NEG_NOTE } from '../../lib/net';
import { cumShare, dash, discRate, pct, pctFine, price, ptTxt, reachAt, scaled, share, shareBy, shownCell } from '../../lib/metrics';
import { CmpView } from './CmpView';
import { recDays } from '../../lib/coverage';
import { buckets, GRAIN_LABEL, type Bucket, type Grain } from '../../lib/grain';
import { discAmt, peakAmt, peakRate, rateOf } from '../../lib/disc';
import { RUN_MIN } from '../../lib/claims';
import { discEvent } from '../../lib/profiles';
import { SellShape } from './SellShape';
import { dayBlocks, haveSql, moveOf, sameDowBlocks, shapeTrend, shareOf, TREND_LABEL, trendModes, trendSql, weekBlocks, weekLabel, type TrendMode } from '../../lib/trend';
import { dayState, dayStates } from '../../lib/coverage';
import { SD } from '../../lib/compare';

/** なぞっている途中（peek でなければ）／タップで読み出している棒（peek） */
type Drag = { k: 'h' | 'd'; lo: number; hi: number; peek?: boolean } | null;


const nodeKey = (n: Node) => n.join(':');

/** パネルの状態（重なり画面を離れて戻ったときに元どおりにするため） */
export type PanelMemo = { sc: Scope; orig: Scope; stack: Node[]; hl: number | null; dp: Node[] | null; /** 見ているグラフ（時間帯・内訳・日別・推移） */ view?: GView; /** 値引の並べ方（時間帯ごと・日ごと）。範囲を変えても残す（UI69-07） */ vAx?: 'h' | 'd'; /** 推移で見ている所 */ mv?: ['up' | 'dn', 'amt' | 'share']; /** 日別の並べ方（日・週・月。CA04） */ dg?: Grain };
type GView = 'h' | 'k' | 'd' | 't' | 'v';

export function CellPanel({ init, psel, tableHours, onClose, onExit, onStockout, onMatrix, onFind, onCmp, onCmpOff, memo, onMemo, trendOnly }: {
  /** 推移モードのグラフ：推移だけを出す（見るのグラフには推移を出さない） */ trendOnly?: boolean;
  init: Scope; /** 表の期間（正本） */ psel: DateSelection; tableHours: number[];
  /** ひとつ前の画面へ */ onClose: () => void;
  /** 重なり画面をすべて閉じて表へ */ onExit?: () => void;
  /** 商品のとき：売り切れの疑い（最後に売れた時刻の日別推移）へ。今の項目と範囲（店・日）を渡す（UI-04） */ onStockout?: (sc: Scope) => void;
  /** 日×時間帯の表へ */ onMatrix?: (sc: Scope) => void;
  /** ほかの項目を探して切り替える（店・日付・時間帯はそのまま。UI-08） */ onFind?: () => void;
  /** 並べる相手を変える・やめる（共通の設定） */ onCmp?: () => void; onCmpOff?: () => void;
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
  // グラフを1つずつ切り替えて見る
  const [view, setView] = useState<GView>(memo?.view ?? 'h');
  // 値引のグラフ：時間帯ごとか、日ごとか
  const [vAx, setVAx] = useState<'h' | 'd'>(memo?.vAx ?? 'h');
  // 見るのグラフの日付は、表と同じくいつも日ごと（週・月の流れは推移で見る）
  const dg: Grain = v.dg ?? 'd';
  const [gPeek, setGPeek] = useState<number | null>(null);
  const memoRef = useRef(onMemo);
  memoRef.current = onMemo;
  const [drag, setDrag] = useState<Drag>(null);
  const [sibOpen, setSibOpen] = useState(false);
  const mi = v.metric === 'q' ? 0 : 1;
  const fmt = (x: number) => (mi ? money(x, v.unit) : fmtQty(x) + '点');

  const pdates = psel.dates;
  const sqls = useMemo(() => { const q = panelSql(ds, sc, pdates, cond); return [q.kidsH, q.kidsD, q.tot]; }, [ds, sc, pdates, cond]);
  const q = useSql(sqls, ([a, b, t]) => ({ sc, d: shapePanel(ds, sc, a as unknown as Row[], b as unknown as Row[], (t[0] || {}) as Record<string, number>) }));
  const sibQ = useSql(sibOpen && sc.node[0] >= 0 ? [siblingSql(ds, sc.node, sc, mi, cond)] : null, ([r]) => {
    const m = new Map(r.map((x) => [Number(x.k), Number(x.v)]));
    return siblings(ds, sc.node).map((id) => ({ id, v: m.get(id) || 0 })).sort((a, b) => b.v - a.v);
  });

  // B の「推移」：選んだ期間の最後の日から、週（7日）ずつさかのぼって比べる（見ているときだけ問い合わせる）
  // 推移の並べ方：日別・同曜日別・週別。選んだ区間が7日より短ければ同曜日別と日別、7日以上なら週別と日別（意味の無い方は出さない）
  const tms = trendModes(psel.calendar);
  const setTm = (k: TrendMode) => set({ tm: k });
  const tm: TrendMode = v.tm && tms.includes(v.tm) ? v.tm : tms[0];
  const weeks = useMemo(() => {
    const end = pdates.length ? pdates[pdates.length - 1] : ds.dates.length - 1;
    return tm === 'd' ? dayBlocks(ds.dates, end) : tm === 's' ? sameDowBlocks(ds.dates, psel.calendar) : weekBlocks(ds.dates, end);
  }, [ds, pdates, psel.calendar, tm]);
  const tq = useSql((trendOnly || view === 't') && weeks.length >= 2 ? [trendSql(ds, sc, weeks, cond), haveSql(sc, weeks)] : null, ([r, h]) => {
    // あるはずの店×日：取り込んだ期間に入るもの（記録が無い日も、欠けとして数える）
    const cov = dayStates(ds).covered, ex: { x: number; s: number }[] = [];
    for (const w of weeks) for (const d of w.dates) for (let s = 0; s < ds.stores.length; s++) if ((sc.store < 0 || sc.store === s) && cov.has(s * SD + d)) ex.push({ x: d, s });
    // 結果は、問い合わせたときの週・店・時間帯と組にして持つ（分母もこの組から数える。UI74b-01）
    return { weeks, store: sc.store, hours: sc.hours, t: shapeTrend(r, h, weeks, ds.dates, mi, ex) };
  }, [weeks, mi]);
  const [mvTab, setMvTab] = useState<'up' | 'dn'>(memo?.mv?.[0] ?? 'up');
  // 推移の見方：売上の差／構成比の差（全体の増減に左右されずに、中で何が伸びたかを見る）
  const [mvKind, setMvKind] = useState<'amt' | 'share'>(memo?.mv?.[1] ?? 'amt');
  useEffect(() => { memoRef.current?.({ sc, orig, stack, hl, dp, view, vAx, mv: [mvTab, mvKind] }); }, [sc, orig, stack, hl, dp, view, vAx, mvTab, mvKind]);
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
  const dSelN = useMemo(() => { const s = new Set(dsc.sel.dates); return new Set(dIdx.map((k, n) => (s.has(k) ? n : -1)).filter((n) => n >= 0)); }, [dIdx, dsc.sel.dates]);

  const kidsOK = !!data && dsc.node[0] < 3 && data.kidsH.size > 1;

  const hlOk = hl != null && !!data?.kidsH.has(hl) ? hl : null;
  const setHl = (id: number | null) => { setHlRaw(id); setDp(id != null && data ? [[data.CL, id]] : null); };

  const hk = data && hlOk != null ? { H: data.kidsH.get(hlOk)!, D: data.kidsD.get(hlOk) } : null;
  const zeros = useMemo(() => ds.dates.map((): Cell => [0, 0, 0, 0]), [ds]);
  const serH = data ? (hk ? hk.H : data.byH) : [];
  const serD = data ? (hk ? hk.D || zeros : data.byD) : [];

  // 縦軸の目盛り（金額は千円、数量は点）
  // 合計・1日平均（共通の設定 v.per）。時間帯の棒・表・読み出し値は、どれも同じ shownCell を通す（画面で別々に割らない。UI74-02）。
  // 分母は、集計した範囲（dsc。今の sc ではない）の記録のある日。0日なら算出不可（UI74-04・T74-07）
  const per = v.per ?? 'sum';
  const hDays = recDays(ds, dsc.store, dsc.sel.dates);
  const hNa = per === 'day' && !hDays;
  const hv1 = (c: Cell): Cell => (shownCell(c, hDays, per) ?? c) as Cell;
  const serHv = serH.map(hv1), byHv = data ? data.byH.map(hv1) : [];
  const yAxis = mi ? { fmt: (x: number) => (x / 1000).toLocaleString(), unit: '千円' } : { fmt: (x: number) => x.toLocaleString(), unit: '点' };
  const dragH = drag?.k === 'h' ? ([drag.lo, drag.hi] as [number, number]) : null;
  const dragD = drag?.k === 'd' ? ([drag.lo, drag.hi] as [number, number]) : null;
  const dLab = (n: number) => ds.dates[dIdx[n]].label.replace(/\(.\)/, '');
  const one = dSelN.size === 1 ? [...dSelN][0] : -1;
  const step = dIdx.length > 20 ? 7 : dIdx.length > 10 ? 2 : 1;
  const dTick = (n: number) => (n === one ? dLab(n) : one >= 0 && Math.abs(n - one) <= (step > 2 ? 2 : 1) ? '' : n % step === 0 ? dLab(n) : '');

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
  const narrow = (k: 'h' | 'd', lo: number, hi: number) => {
    // 売上の無い時台・日も選べる（売れていないこと自体を調べたいことがある。UI-11）
    if (k === 'h') { const hs = ds.hours.slice(lo, hi + 1); setSc({ ...sc, hours: hs }); toast(`${hLabel(hs, ds.hours)}に絞りました（「元のマスに戻す」で戻せます）`); }
    else { const d = dIdx.slice(lo, hi + 1), ns = selSpan(ds, psel, ds.dates[d[0]].ymd, ds.dates[d[d.length - 1]].ymd); setSc({ ...sc, sel: ns }); toast(`${selLabel(ds, ns)}に絞りました（「元のマスに戻す」で戻せます）`); }
  };

  // ---- 読み出し（なぞっている・タップした棒があればその範囲）
  // 累積：マイナスを含む並びでは出さない（lib/net.ts）
  const cumTo = (vals: number[], end: number) => { const m = cumShare(vals, end); return m.v == null ? '' : ` ・累積${pct(m)}`; };
  const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  const hLab = (lo: number, hi: number) => (lo === hi ? hn(ds.hours[lo]) : hourLabel(ds.hours[lo], ds.hours[hi]));
  const rdH = dragH
    ? { c: sumAt(serH, range(dragH[0], dragH[1])), t: hLab(dragH[0], dragH[1]) + cumTo(serH.map((x) => x[mi]), dragH[1]) }
    : { c: sumAt(serH, hIdx), t: hLabel(dsc.hours, ds.hours) + (hk ? '・' + hlName : '') };
  const rdD = dragD
    ? { c: sumAt(serD, range(dragD[0], dragD[1]).map((n) => dIdx[n])), t: (dragD[0] === dragD[1] ? ds.dates[dIdx[dragD[0]]].label : `${dLab(dragD[0])}〜${dLab(dragD[1])}`) + cumTo(dIdx.map((k) => serD[k][mi]), dragD[1]) }
    : { c: sumAt(serD, dsc.sel.dates), t: selLabel(ds, dsc.sel) + (hk ? '・' + hlName : '') };

  // ---- KPI
  // 構成比：分母を作る同じ階層の項目にマイナスがあれば出さない（lib/net.ts）
  const sh = (a: Cell, b: Cell, ok: boolean) => pctFine(shareBy(a[1], b[1], ok));
  const kidsOk = !hasNeg([...data.kidsH.values()].map((H) => sumAt(H, hIdx)[1]));
  const dr = discRate(c);
  const kp: [string, ReactNode][] = [
    ['金額', money(c[1], v.unit)], ['数量', <>{fmtInt(c[0])}<small>点</small></>], ['単価', price(c[0], c[1]).v != null ? <>{fmtInt(price(c[0], c[1]).v!)}<small>円</small></> : '—'],
    ['値引', <>{money(c[2] ? -c[2] : 0, v.unit)}<small>{dr.v != null ? ` ${pct(dr, { digits: 1 })}` : ''}</small></>],
  ];
  if (hk) kp.push([`${nodeName(ds, dsc.node)}内の比率`, sh(c, data.cell, kidsOk)]);
  else if (dsc.node[0] > 0) kp.push([`${nodeName(ds, parentOf(ds, dsc.node))}内の比率`, sh(c, data.parT, data.parOk)]);
  if (hk || dsc.node[0] >= 0) kp.push(['全体比', sh(c, data.allT, hk ? data.kidAllOk : data.allOk)]);

  // ---- 表と範囲がずれたとき：表に反映／表で開く
  const moved = !sameArr(sc.hours, orig.hours) || !sameArr(sc.sel.dates, orig.sel.dates);
  const diff = moved && (!sameArr(sc.hours, tableHours) || !sameTarget(sc.sel, psel));
  const keyMoved = !sameNode(sc.node, init.node);
  const apply = () => {
    const n = sc.node;
    const path = n[0] < 0 ? [] : n[0] < 3 ? chainOf(ds, n[0], n[1]) : chainOf(ds, 2, ds.levels[3][n[1]][1]);
    const all = sameArr(sc.hours, ds.hours);
    // 期間は、絞った範囲の指定（正本）のまま渡す。選んだ日を範囲に広げない（UI-06・UI72c-02）
    const per = sameSpec(sc.sel, psel) ? {} : sc.sel.spec;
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
      {hk && <em className="hln"><i style={{ background: 'var(--gb1)' }} />{hlName}</em>}
    </span>
  );
  const sub = (
    <>
      {sc.store < 0 ? '全店' : ds.stores[sc.store] + '店'}・{selLabel(ds, sc.sel)}・{hLabel(sc.hours, ds.hours)}
      {moved && <button className="rs" onClick={() => setSc({ ...orig, node: sc.node })}>元のマスに戻す</button>}
    </>
  );
  const peekBtn = (k: 'h' | 'd') => (drag?.peek && drag.k === k
    ? <button className="nar" onClick={() => narrow(k, drag.lo, drag.hi)}>この{k === 'h' ? '時間' : '日'}に絞る</button> : null);

  const foot = diff || keyMoved ? (
    <div className="csf"><span><b>{diff ? '表と範囲が違います' : name}</b>{diff ? `${selLabel(ds, sc.sel)}・${hLabel(sc.hours, ds.hours)}` : 'を表で見る'}</span>
      <button className="ok" onClick={apply}>{keyMoved ? '表で開く' : '表に反映'}</button></div>
  ) : null;
  const sibPanel = sibOpen && (
    <div className="sibp" role="listbox" aria-label={`同じ${LV[sc.node[0]]}`}>
      <p>同じ{LV[sc.node[0]]}に切り替え（今の範囲の{mi ? '金額' : '数量'}。売れていないものも選べます）</p>
      {onFind && <button className="sibf" onClick={() => { setSibOpen(false); onFind(); }}>ほかの商品・部門を探す（店・日付・時間帯はそのまま）</button>}
      {!sibQ.data ? <p className="mut">集計中…</p> : (() => { const parts = sibQ.data.map((x) => x.v); return sibQ.data.map((s) => (
        <button key={s.id} role="option" aria-selected={s.id === sc.node[1]} disabled={s.id === sc.node[1]} onClick={() => goTo([sc.node[0], s.id])}>
          <span>{ds.levels[sc.node[0]][s.id][0]}</span><b>{fmt(s.v)}</b><em>{dash(share(s.v, parts), () => pct(share(s.v, parts)))}</em>
        </button>)); })()}
    </div>
  );

  // 1つのグラフは1つの問いに答える。時間帯・内訳・日別・推移を切り替え、棒は一色、目盛りは1つ
  // 内訳：差し引きのまま（マイナスも行に残す。0 の行は出さない）。並びは多い順（マイナスは最後）
  const kids = kidsOK ? [...data.kidsH.entries()].map(([id, H]) => ({ id, name: ds.levels[data.CL][id][0], v: sumAt(H, hIdx)[mi], H })).filter((x) => x.v !== 0 || x.H.some((z) => z[0] !== 0 || z[1] !== 0)).sort((a, b) => b.v - a.v) : [];
  const kTot = kids.reduce((a, x) => a + x.v, 0);
  const hasD = dIdx.length > 1;
  const hasT = weeks.length >= 2;
  const hasV = discAmt(data.cell) > 0;
  const vw: GView = trendOnly ? 't' : (view === 'k' && !kids.length) || (view === 'd' && !hasD) || view === 't' || (view === 'v' && !hasV) ? 'h' : view;
  // 見方の切り替えは、今の範囲で意味のあるものだけ出す（押しても何も起きないボタンを置かない）。
  // 選んでいた見方が今の範囲で出せないときは、時間帯に戻したことと理由を1行出す（黙って変えない。課題9）
  const tabs0 = ([['h', '時間帯', ''], ['k', '内訳', kids.length ? '' : 'この中に分けられる内訳がありません'], ['d', '日付', hasD ? '' : '1日だけなので、日付の並びはありません（期間を2日以上にすると出ます）'],
    ['t', '推移', hasT ? '' : '推移は、同じ曜日の並びが2週以上あるときに出します'], ['v', '値引', hasV ? '' : 'この範囲に値引はありません']] as [GView, string, string][]);
  // 推移は推移モードのもの（見るのグラフには出さない。見るに範囲の外の並びを混ぜない）
  const tabs = tabs0.filter(([k, , why]) => !why && k !== 't');
  const cap = (x: number) => (mi ? (x / 1000).toLocaleString(undefined, { maximumFractionDigits: x >= 100000 ? 0 : 1 }) : Math.round(x).toLocaleString());
  const peekOf = (k: 'h' | 'd') => (drag?.peek && drag.k === k ? drag.lo : null);
  const setPeek = (k: 'h' | 'd') => (i: number | null) => setDrag(i == null ? null : { k, lo: i, hi: i, peek: true });
  const hv = serH.map((x) => x[mi]);
  const r5 = reachAt(hv, 0.5), r8 = reachAt(hv, 0.8);
  let pkH = -1; hv.forEach((x, i) => { if (x > 0 && (pkH < 0 || x > hv[pkH])) pkH = i; });
  const dv = dIdx.map((k) => serD[k][mi]);
  // 1日平均の分母：店の明細がある日（記録のある日）。その項目が売れなかった日も入れる（売れた日だけで割ると、たまにしか売れない項目の平均が高く出る。R06）
  const dRec = dIdx.filter((k) => dayState(ds, sc.store, k) === 'rec');
  const dSum = dRec.reduce((a, k) => a + serD[k][mi], 0);
  let pkD = -1; dv.forEach((x, i) => { if (x > 0 && (pkD < 0 || x > dv[pkD])) pkD = i; });
  const wd = (n: number) => { const w = new Date(ds.dates[dIdx[n]].ymd.replace(/\//g, '-') + 'T00:00:00').getDay(); return w === 6 ? 'sa' as const : w === 0 ? 'su' as const : '' as const; };
  // 選んでいる範囲（なぞって絞った・表で時間帯を絞っている）の売上を、グラフのすぐ上に出す
  const hAll = sumAt(serH, ds.hours.map((_, i) => i)), hIn = sumAt(serH, hIdx);
  const hPart = hIdx.length < ds.hours.length, hMoved = !sameArr(sc.hours, orig.hours);
  const dAll = sumAt(serD, dIdx), dIn = sumAt(serD, dsc.sel.dates);
  const dPart = dsc.sel.dates.length < dIdx.length, dMoved = !sameArr(sc.sel.dates, orig.sel.dates);
  // 選んだ範囲が全体の何%か。並びにマイナスがあれば出さない（分母が差し引きなので、100% を超えることがある）
  const pctOf = (a: Cell, b: Cell, series: number[]) => dash(shareBy(a[mi], b[mi], !hasNeg(series)), () => pct(shareBy(a[mi], b[mi], !hasNeg(series))));
  const hlChip = hk && (
    <div className="hlb"><i className="gbsw" /><b>{hlName}</b>の分を重ねています
      <button onClick={() => goTo([data.CL, hlOk!], hlName)}>中へ ›</button>
      <button onClick={() => setHl(null)}>解除</button></div>
  );
  return (
    <Shell titleId={titleId} title={title} sub={sub} onClose={onClose} onBack={stack.length ? back : undefined} busy={stale} foot={foot}>
      {q.error && <p className="err">集計できませんでした：{q.error}</p>}
      {sibPanel}
      <p className="gbk"><b>{money(c[1], v.unit)}</b>・{fmtInt(c[0])}点{dash(price(c[0], c[1]), (x) => `・単価${fmtInt(x)}円`).replace(/^—$/, '')}・値引{rateOf(c)}{hk ? `・${name}の${sh(c, data.cell, kidsOk)}` : dsc.node[0] >= 0 ? `・全体の${sh(c, data.allT, data.allOk)}` : ''}</p>
      {onCmp && onCmpOff && <CmpView sc={dsc} cond={cond} mi={mi as 0 | 1} onChange={onCmp} onOff={onCmpOff} />}
      {!trendOnly && tabs.length > 1 && (
        <div className="gbt" role="tablist" aria-label="グラフ">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={vw === k} onClick={() => { setDrag(null); setView(k); }}>{l}</button>)}</div>
      )}
      {!trendOnly && view !== vw && (
        <p className="gbn">{tabs0.find(([k]) => k === view)?.[2]}（時間帯で出しています）</p>
      )}

      {vw === 'h' && (
        <>
          <section className="ch gb">
            <h4>何時に売れるか<small>{selLabel(ds, dsc.sel)}・{mi ? '金額' : '数量'}・棒と表は{per === 'day' ? (hDays ? `1日平均（記録のある${hDays}日で割る）` : '1日平均：記録のある日が無く算出不可') : '合計'}</small></h4>
            {hlChip}
            {dragH ? <Readout c={hv1(rdH.c)} t={rdH.t} unit={v.unit} extra={peekBtn('h')} />
              : hPart ? <p className="gbs sel"><span><b>{hLabel(dsc.hours, ds.hours)}</b>の売上　<b>{money(hv1(hIn)[1], v.unit)}</b>・{fmtQ(hv1(hIn)[0])}点・1日の{pctOf(hIn, hAll, hv)}</span>{hMoved && <button className="rs" onClick={() => setSc({ ...sc, hours: orig.hours })}>元に戻す</button>}</p>
              : <p className="gbs">{pkH >= 0 ? <>いちばん売れる <b>{hn(ds.hours[pkH])}</b>{r5 != null && <>・半分に届く <b>{hn(ds.hours[r5])}</b></>}{r8 != null && <>・8割 <b>{hn(ds.hours[r8])}</b></>}</> : (hv.some((x) => x !== 0) ? 'プラスの売上の時台がありません（差し引きはマイナス）' : '売上がありません')}</p>}
            <Bars n={ds.hours.length} value={(i) => (hNa ? undefined : byHv[i][mi])} over={hk ? (i) => (hNa ? 0 : serHv[i][mi]) : undefined} on={(i) => hSel.has(i)}
              tick={(i) => (i % 2 ? '' : String(ds.hours[i] >= 24 ? ds.hours[i] - 24 : ds.hours[i]))} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
              peek={peekOf('h')} onPeek={setPeek('h')} onNarrow={(lo, hi) => narrow('h', lo, hi)} onRange={(r) => setDrag(r ? { k: 'h', lo: r[0], hi: r[1] } : null)} label="時間ごとの売上（左右の矢印で読む）" />
            {hasNeg(hv) && <p className="gbn neg">{NEG_NOTE}</p>}
            <ShareTable keys={ds.hours.map((_, i) => i)} label={(i) => ds.hours[i] + '時'} src={hNa ? serH.map(() => [0, 0, 0, 0] as Cell) : serHv} sel={hSel} ox={ox} mi={mi} unit={v.unit} onPick={(i) => narrow('h', i, i)} />
          </section>
          {kids.length > 1 && (
            <section className="ch gb">
              <h4>どれが早く売れるか<small>{LV[data.CL]}・{mi ? '金額' : '数量'}の多い順</small></h4>
              <HeatRows hours={ds.hours} hl={hlOk} onPick={(id) => setHl(hlOk === id ? null : id)}
                amount={(x) => money(x, v.unit)}
                expand={data.CL < 3 ? (id) => <HeatDrill node={[data.CL, id]} sc={dsc} cond={cond} mi={mi} amount={(x) => money(x, v.unit)} /> : undefined}
                rows={kids.slice(0, 12).map((x) => { const a = x.H.map((z) => z[mi]); return { id: x.id, name: x.name, vals: a, q: x.H.map((z) => z[0]), a: x.H.map((z) => z[1]), half: halfOf(a, ds.hours) }; })}
                note={kids.length > 12 ? `。上位12件（全${kids.length}件は「内訳」に）` : ''} />
            </section>
          )}
          {kids.length > 1 && <SellShape sc={dsc} cond={cond} kids={kids.slice(0, 12).map((x) => ({ id: x.id, name: x.name }))} level={data.CL} />}
          {sc.node[0] === 3 && onStockout && (
            <div className="sobtn"><button onClick={() => onStockout(sc)}>最後に売れた時刻の日別推移（売り切れの疑い）</button></div>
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
          {dg !== 'd' && dIdx.length > 1 ? (() => {
            // 週・月にまとめる（CA04）。値はまとまりの日の和。記録のある日が無いまとまりは 0 ではなく「記録なし」
            // 枠の暦：表の指定の期間のままなら指定から（欠測で範囲を変えない。INV-T01）
            const bs = buckets(ds, psel.calendar, dg);
            // 枠の分母は記録のある日（coverage.ts の recDays。表と同じ）。1日平均は、いつも枠の合計 ÷ 枠の分母から計算し直す
            const recN = (b: Bucket) => recDays(ds, sc.store, b.dates);
            // 元の合計・分母・表示する値を別々に持つ（表示した値から別の値を計算しない。UI74-01）
            const sv = (b: Bucket) => { const n = recN(b); return n ? scaled(b.dates.reduce((s, k) => s + serD[k][mi], 0), n, per) : null; };
            const val = (b: Bucket) => sv(b)?.shown.v ?? undefined;
            const selS = new Set(dsc.sel.dates);
            return <>
              <p className="gbs">{GRAIN_LABEL[dg]}に{bs.length}まとまり。{dg === 'w' ? '週は月曜はじまり。' : ''}期間の端などで日数が足りないまとまりは「一部」（合計は小さく出ます。1日平均もくらべてください）</p>
              <Bars n={bs.length} value={(n) => val(bs[n])} on={(n) => bs[n].dates.every((k) => selS.has(k))}
                tick={(n) => (dg === 'm' ? bs[n].label : bs.length > 8 && n % 2 ? '' : bs[n].label.split('〜')[0])} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
                peek={gPeek} onPeek={setGPeek} onNarrow={(lo, hi) => { const ns = selSpan(ds, psel, bs[lo].ymds[0], bs[hi].ymds[bs[hi].ymds.length - 1]), d = ns.dates; if (!d.some((k) => dayState(ds, sc.store, k) === 'rec')) { toast(`${sc.store < 0 ? '' : ds.stores[sc.store] + '店に'}記録のある日が無い枠です（範囲はそのまま）`); return; } setSc({ ...sc, sel: ns }); toast(`${selLabel(ds, ns)}に絞りました（「元のマスに戻す」で戻せます）`); }}
                label={`${GRAIN_LABEL[dg]}の売上・${v.per === 'day' ? '1日平均' : '合計'}（左右の矢印で読む、Enter でそのまとまりに絞る）`} />
              {gPeek != null && <p className="gbs sel"><span><b>{bs[gPeek].label}{bs[gPeek].partial ? '（一部）' : ''}</b>　{val(bs[gPeek]) == null ? '記録なし' : fmt(val(bs[gPeek])!)}</span></p>}
              <details className="ctd" open>
                <summary>表で見る（{GRAIN_LABEL[dg]}）</summary>
                <table className="ctb">
                  <thead><tr><th /><th>{mi ? '金額' : '数量'}（合計）</th><th>記録のある日</th><th>1日平均</th></tr></thead>
                  <tbody>{bs.map((b) => { const s2 = sv(b), n = recN(b); return (
                    <tr key={b.key}><th>{b.label}{b.partial ? <small>（一部）</small> : null}</th><td>{!s2 ? <small className="mut">記録なし</small> : fmt(s2.total)}</td><td>{n}/{b.span}日</td><td>{!s2 || s2.avg.v == null ? '—' : fmt(s2.avg.v)}</td></tr>
                  ); })}</tbody>
                </table>
              </details>
            </>;
          })() : <>
          {dragD ? <Readout c={rdD.c} t={rdD.t} unit={v.unit} extra={peekBtn('d')} />
            : dPart ? <p className="gbs sel"><span><b>{selLabel(ds, dsc.sel)}</b>の売上　<b>{money(dIn[1], v.unit)}</b>・{fmtInt(dIn[0])}点・期間の{pctOf(dIn, dAll, dv)}</span>{dMoved && <button className="rs" onClick={() => setSc({ ...sc, sel: orig.sel })}>元に戻す</button>}</p>
            : <p className="gbs">{pkD >= 0 ? <>いちばん売れた日 <b>{ds.dates[dIdx[pkD]].label}</b>・1日平均 <b>{dRec.length ? fmt(dSum / dRec.length) : '—'}</b><small>（記録のある{dRec.length}日で割る）</small></> : (dv.some((x) => x !== 0) ? 'プラスの売上の日がありません（差し引きはマイナス）' : '売上がありません')}</p>}
          <Bars n={dIdx.length} value={(n) => data.byD[dIdx[n]][mi]} over={hk ? (n) => (hk.D?.[dIdx[n]]?.[mi]) || 0 : undefined} on={(n) => dSelN.has(n)}
            tick={dTick} mark={wd} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
            peek={peekOf('d')} onPeek={setPeek('d')} onNarrow={(lo, hi) => narrow('d', lo, hi)} onRange={(r) => setDrag(r ? { k: 'd', lo: r[0], hi: r[1] } : null)} label="日ごとの売上（左右の矢印で読む）" />
          {hasNeg(dv) && <p className="gbn neg">{NEG_NOTE}</p>}
          <p className="gbn"><span className="wk" aria-hidden="true"><i className="sa" />土<i className="su" />日</span></p>
          <ShareTable keys={dIdx} label={(k) => ds.dates[k].label} src={serD} sel={new Set(dsc.sel.dates)} mi={mi} unit={v.unit} onPick={(k) => { const n = dIdx.indexOf(k); narrow('d', n, n); }} />
          </>}
          <div className="sobtn">
            {onMatrix && <button onClick={() => onMatrix(sc)}>日×時間帯で見る</button>}
          </div>
        </section>
      )}

      {vw === 'v' && (() => {
        // いつ値引きしているか（時間帯か日ごと）。行を選んでいれば、その項目の値引率を出す
        const day = vAx === 'd' && hasD;
        const cells: Cell[] = day ? dIdx.map((k) => serD[k]) : serH;
        const sel = day ? dSelN : hSel;
        const inC = sumAt(cells, [...sel]);
        const lab = (i: number) => (day ? ds.dates[dIdx[i]].label : hn(ds.hours[i]));
        const pr = peakRate(cells), pa = peakAmt(cells);
        const dg = day ? dragD : dragH, k: 'h' | 'd' = day ? 'd' : 'h';
        const part = day ? dPart : hPart, moved = day ? dMoved : hMoved;
        const line = (cl: Cell) => <>値引率 <b>{rateOf(cl)}</b>・値引 <b>{money(discAmt(cl), v.unit)}</b>（売上 {money(cl[1], v.unit)}）</>;
        const dk = kidsOK ? [...data.kidsH.entries()].map(([id, H]) => ({ id, name: ds.levels[data.CL][id][0], H, v: discAmt(sumAt(H, hIdx)) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v) : [];
        // 値引の出来事（イベント型・時間差型）：始まり・山・終わりと、売上の山から何時間後か。時間帯の並びで見る
        const ev = discEvent(ds.hours, serH.map(discAmt), serH.map((c) => c[1]));
        const hh = (h: number) => (h >= 24 ? `翌${h - 24}時台` : `${h}時台`);
        return (
          <>
            {ev && (
              <section className="ch gb">
                <h4>値引はいつ起きたか<small>{selLabel(ds, dsc.sel)}・時台ごとの値引の合計</small></h4>
                <div className="evg">
                  <div><small>始まり</small><b>{hh(ev.first)}</b></div>
                  <div><small>山</small><b>{hh(ev.peak)}</b></div>
                  <div><small>終わり</small><b>{hh(ev.last)}</b></div>
                  <div><small>売上の山（{hh(ev.salesPeak)}）から</small><b>{ev.lag === 0 ? '同じ時台' : ev.lag > 0 ? `${ev.lag}時間後` : `${-ev.lag}時間前`}</b></div>
                </div>
                <p className="gbn">値引のあった時台 {ev.hours}・範囲の中の合計で見た山（日ごとの山の真ん中ではない）</p>
              </section>
            )}
            <section className="ch gb">
              <h4>いつ値引きしているか<small>{day ? hLabel(dsc.hours, ds.hours) : selLabel(ds, dsc.sel)}・値引率</small></h4>
              {hasD && (
                <div className="gbq" role="group" aria-label="並べ方">
                  <button aria-pressed={!day} onClick={() => { setDrag(null); setVAx('h'); }}>時間帯ごと</button>
                  <button aria-pressed={day} onClick={() => { setDrag(null); setVAx('d'); }}>日ごと</button>
                </div>
              )}
              {hk && (
                <div className="hlb"><i className="gbsw" /><b>{hlName}</b>の値引率を出しています
                  <button onClick={() => goTo([data.CL, hlOk!], hlName)}>中へ ›</button>
                  <button onClick={() => setHl(null)}>解除</button></div>
              )}
              {dg ? <p className="gbs sel"><span><b>{dg[0] === dg[1] ? lab(dg[0]) : `${lab(dg[0])}〜${lab(dg[1])}`}</b>　{line(sumAt(cells, range(dg[0], dg[1])))}</span>{peekBtn(k)}</p>
                : part ? <p className="gbs sel"><span><b>{day ? selLabel(ds, dsc.sel) : hLabel(dsc.hours, ds.hours)}</b>　{line(inC)}</span>{moved && <button className="rs" onClick={() => setSc(day ? { ...sc, sel: orig.sel } : { ...sc, hours: orig.hours })}>元に戻す</button>}</p>
                : <p className="gbs">{pa >= 0
                  // 値引があるかどうかは、値引の額で決める（「いちばん高い」の足切りとは別。足切りで選べる所が無くても、額と全体の率は出す）
                  ? <>値引率がいちばん高い {pr >= 0 ? <><b>{lab(pr)}</b> {rateOf(cells[pr])}</> : <b>基準を満たす{day ? '日' : '時台'}なし</b>}・値引がいちばん多い <b>{lab(pa)}</b> {money(discAmt(cells[pa]), v.unit)}・全体 <b>{rateOf(inC)}</b></>
                  : '値引はありません'}</p>}
              <Bars n={cells.length} value={(i) => { const m = discRate(cells[i]); return m.v != null ? m.v * 100 : m.why === 'empty' ? undefined : null; }} zeroMark on={(i) => sel.has(i)}
                tick={day ? dTick : (i) => (i % 2 ? '' : String(ds.hours[i] >= 24 ? ds.hours[i] - 24 : ds.hours[i]))} mark={day ? wd : undefined}
                yfmt={(x) => String(Math.round(x * 10) / 10)} unit="%" cap={(x) => x.toFixed(x < 10 ? 1 : 0)}
                peek={peekOf(k)} onPeek={setPeek(k)} onNarrow={(lo, hi) => narrow(k, lo, hi)} onRange={(r) => setDrag(r ? { k, lo: r[0], hi: r[1] } : null)}
                label={day ? '日ごとの値引率（左右の矢印で読む）' : '時間ごとの値引率（左右の矢印で読む）'} />
              <p className="gbn">値引率＝値引（税抜）÷（売上＋値引）。売上の少ない{day ? '日' : '時台'}は率が跳ねやすいので、「いちばん高い」は、売上がほかの{day ? '日' : '時台'}の平均の3割に満たないものを外して選んでいます。差し引きの売上がマイナス（返品など）の{day ? '日' : '時台'}は、率を出しません（算出対象外。金額は出します）。</p>
            </section>
            {dk.length > 0 && (
              <section className="ch gb">
                <h4>どこで値引きしているか<small>{LV[data.CL]}・値引の多い順</small></h4>
                <HeatRows hours={ds.hours} hl={hlOk} onPick={(id) => setHl(hlOk === id ? null : id)} amount={(x) => money(x, v.unit)} marks={false} tail="値引率"
                  expand={data.CL < 3 ? (id) => <HeatDrill disc node={[data.CL, id]} sc={dsc} cond={cond} mi={mi} amount={(x) => money(x, v.unit)} /> : undefined}
                  rows={dk.slice(0, 12).map((x) => discRow(x, (a) => money(a, v.unit), undefined, hIdx))}
                  legend={<>濃いほど、その行の中で値引の多い時間（行ごとに、いちばん多い時間がいちばん濃い）。右は値引率。行を選ぶと、上の棒がその項目になり、下にその中の内訳が出ます{dk.length > 12 ? `。値引の多い順に12件（全${dk.length}件）` : ''}。</>} />
              </section>
            )}
          </>
        );
      })()}

      {vw === 't' && !hasT && <section className="ch gb"><p className="mut">{tabs0.find(([k]) => k === 't')?.[2]}</p></section>}
      {vw === 't' && hasT && (() => {
        // 今の条件に対応する結果だけを描く（名前・階層に使う data も、今の条件のものがそろってから）。失敗は失敗として出し、古い結果は出さない（UI74b-01）
        if (tq.error) return <section className="ch gb"><p className="err">集計できませんでした：{tq.error}</p></section>;
        const td = tq.data, t = td?.t;
        if (tq.loading || !tq.fresh || !td || !t || stale || !data) return <section className="ch gb" aria-busy="true"><p className="mut">集計中…</p></section>;
        const weeks = td.weeks;
        // 並べ方ごとの言葉（日別＝日、同曜日別・週別＝週）
        const U = tm === 'd' ? '日' : '週';
        const cur = tm === 'd' ? '直近の日' : tm === 's' ? '直近' : '直近の週', prev = tm === 'd' ? '前の日' : tm === 's' ? '前の週の同じ曜日' : '前の週';
        const dows = tm === 's' ? [...new Set(psel.calendar.map((y) => '日月火水木金土'[new Date(y + 'T00:00:00Z').getUTCDay()]))].join('') : '';
        // 前の週と比べるのは、両方の週に記録のある（店×曜日）だけ。欠けのある週は数を出し、「続けて」もそこで止める（lib/trend.ts）
        const last = weeks.length - 1, lp = t.pair(last), m = moveOf(t.tot, t.ok, lp?.tot);
        // 合計・1日平均（共通の設定）。週の値は 週の合計 ÷ 週の記録のある日、差は そろう分の差 ÷ そろう分の日（scaled。UI74-10）。
        // 伸び率・構成比は、同じ日数で割っても変わらないので、そのまま
        const wDays = weeks.map((w) => recDays(ds, td.store, w.dates));
        const tv = (i: number) => scaled(t.tot[i], wDays[i], per).shown.v;
        const tvs = (i: number) => { const x = tv(i); return x == null ? '算出不可' : fmt(x); };
        const dv1 = (x: number) => (lp ? scaled(x, lp.days, per).shown.v : null);
        const gap = !t.ok[last] || !t.ok[last - 1];
        const cov = (i: number) => (td.store >= 0 ? `記録のある日 ${t.have[i]}/${t.exp[i]}` : `記録のある店×日 ${t.have[i]}/${t.exp[i]}`);
        const share = mvKind === 'share';
        // 構成比を出せない：そろう分の全体が 0 以下、または中にマイナス（返品などで差し引きマイナス）の項目がある
        const noShare = !lp || lp.neg || lp.tot[0] <= 0 || lp.tot[1] <= 0;
        const pt = ptTxt;
        const sg = (x: number) => (x > 0 ? '＋' : x < 0 ? '−' : '±');
        const rows = sc.node[0] < 3 ? [...t.kids.entries()].flatMap(([id, w0]) => {
          if (!ds.levels[data.CL][id]) return [];
          if (!lp || (share && noShare)) return [];
          const [p0, p1] = lp.kid(id);
          const sw = share ? shareOf(w0, t.tot, t.neg) : null;
          const w = sw ? sw.map((x) => x ?? 0) : w0.map((x, i) => scaled(x, wDays[i], per).shown.v ?? 0);
          const mv = sw ? moveOf(w, sw.map((x, i) => x != null && t.ok[i]), [p0 / lp.tot[0], p1 / lp.tot[1]]) : moveOf(w, t.ok, [p0, p1]);
          if (!mv || (share && Math.abs(mv.diff) < 0.0005)) return []; // 構成比は 0.05 ポイントに満たない動きを「動きなし」とする
          const nm = ds.levels[data.CL][id][0];
          return [share
            ? { id, name: nm, w, m: mv, main: <b className={'mv ' + (mv.diff > 0 ? 'up' : 'dn')}>{sg(mv.diff)}{pt(mv.diff)}pt</b>, sub: `いま ${pt(mv.cur)}%`, say: `構成比 ${pt(mv.cur)}%、${prev}より${sg(mv.diff)}${pt(mv.diff)}ポイント` }
            : { id, name: nm, w, m: mv, main: <Rate m={mv} />, sub: dv1(mv.diff) == null ? '—' : `${sg(mv.diff)}${fmt(Math.abs(dv1(mv.diff)!))}`, say: dv1(mv.diff) == null ? `${prev}との差は算出不可` : `${prev}より${per === 'day' ? '1日あたり' : ''}${sg(mv.diff)}${fmt(Math.abs(dv1(mv.diff)!))}` }];
        }) : [];
        const ups = rows.filter((x) => x.m.diff > 0).sort((a, b) => b.m.diff - a.m.diff), dns = rows.filter((x) => x.m.diff < 0).sort((a, b) => a.m.diff - b.m.diff);
        const list = mvTab === 'up' ? ups : dns;
        const pk = wPeek != null && wPeek <= last ? wPeek : null;
        const pm = pk != null && pk > 0 ? moveOf(t.tot.slice(0, pk + 1), t.ok.slice(0, pk + 1), t.pair(pk)?.tot) : null;
        const pgap = pk != null && pk > 0 && (!t.ok[pk] || !t.ok[pk - 1]);
        // 「続けて」の文は3回以上のときだけ（五分五分でも2回続くのは4回に1回。偶然でよく出る大きさは文にしない。docs の「数と文の決まり」）
        const run = (n: number, up: boolean) => (Math.abs(n) >= RUN_MIN ? `（${Math.abs(n)}${U}続けて${up ? '伸びている' : '下がっている'}）` : '');
        return (
          <>
            <section className="ch gb">
              <h4>{name}は伸びているか<small>{tm === 'd' ? '日別' : tm === 's' ? `同曜日別（${dows}）` : '週別（7日）'}・{mi ? '金額' : '数量'}・{per === 'day' ? `1日平均（${U}の記録のある日で割る）` : '合計'}</small></h4>
              {tms.length > 1 && (
                <div className="gbq" role="group" aria-label="推移の並べ方">
                  {tms.map((k) => <button key={k} aria-pressed={tm === k} onClick={() => { setWPeek(null); setTm(k); }}>{TREND_LABEL[k]}</button>)}
                </div>
              )}
              {pk != null
                ? <p className="gbs"><b>{weekLabel(weeks[pk])}</b>　{tvs(pk)}{!t.ok[pk] && <small>（{cov(pk)}）</small>}{pm && <>・{prev}より <Rate m={pm} />{pgap && <small>（そろう分で比較）</small>}</>}</p>
                : <p className="gbs">{cur}（{weekLabel(weeks[last])}）<b>{tvs(last)}</b>{!t.ok[last] && <small>（{cov(last)}）</small>}{m && <>・{prev}より <Rate m={m} />{gap && <small>（そろう分で比較）</small>}{run(m.streak, m.diff > 0)}</>}</p>}
              <Bars n={weeks.length} value={(i) => tv(i) ?? undefined} on={(i) => t.ok[i]} tick={(i) => weekLabel(weeks[i], true)} yfmt={yAxis.fmt} unit={yAxis.unit} cap={cap}
                peek={pk} onPeek={setWPeek} onNarrow={(_lo, hi) => setWPeek(hi)} label={`${TREND_LABEL[tm]}の売上（左右の矢印で読む）`} />
              <p className="gbn">{hLabel(td.hours, ds.hours)}・{tm === 'd' ? `${weeks.length}日` : tm === 's' ? `選んだ区間と同じ曜日を1週ずつ${weeks.length}回` : `週の名前は最初の日・${weeks.length}週（7日に満たない最初の週は入れていません）`}{t.ok.some((x) => !x) && `・うすい棒＝記録の無い日がある${tm === 'd' ? '日' : '区間'}（記録なし・未取込。` + (per === 'day' ? '棒は記録のある日だけで割った1日平均。' : '棒は記録のある日だけの合計。') + `${prev}との比と差は、両方にそろう（店${tm === 'd' ? '' : '×曜日'}）だけで出す）`}</p>
            </section>
            {sc.node[0] < 3 && t.kids.size > 1 && (
              <section className="ch gb">
                <h4>何が伸びて、何が下がっているか<small>{LV[data.CL]}・{cur}と{prev}</small></h4>
                <div className="gbq" role="group" aria-label="比べ方">
                  <button aria-pressed={!share} onClick={() => setMvKind('amt')}>売上の差</button>
                  <button aria-pressed={share} onClick={() => setMvKind('share')}>構成比の差</button>
                  <span>{share ? `${name}の中での割合。全体の増減に左右されない` : `${mi ? '金額' : '数量'}そのものの増減`}</span>
                </div>
                <div className="gbt" role="tablist" aria-label="動き">
                  <button role="tab" aria-selected={mvTab === 'up'} onClick={() => setMvTab('up')}>伸びている {ups.length}</button>
                  <button role="tab" aria-selected={mvTab === 'dn'} onClick={() => setMvTab('dn')}>下がっている {dns.length}</button>
                </div>
                {gap && lp && <p className="gbn">記録の無い日（記録なし・未取込）があるため、{cur}と{prev}は、両方にそろう分（店×曜日 {lp.n}）だけで比べています。{per === 'day' ? `差の1日平均は、そろう分の日（${lp.days}日）で割っています。` : ''}</p>}
                {share && noShare
                  ? <p className="mut gbe">構成比は出していません（算出対象外）：{cur}か{prev}に、差し引きでマイナスになる項目（返品など）があり、割合として読めないためです。「売上の差」は見られます。</p>
                  : list.length ? <MoveList rows={list} onPick={(id, nm) => goTo([data.CL, id], nm)} /> : <p className="mut gbe">{mvTab === 'up' ? `${prev}より伸びたものはありません` : `${prev}より下がったものはありません`}</p>}
              </section>
            )}
          </>
        );
      })()}
    </Shell>
  );
}

function Readout({ c, t, unit, extra }: { c: Cell; t: string; unit: 'k' | 'y'; extra?: ReactNode }) {
  return (
    <div className="rd" aria-live="polite">
      <span>{money(c[1], unit)}<small>{fmtQty(c[0])}点{dash(price(c[0], c[1]), (x) => '・単価' + fmtInt(x) + '円').replace(/^—$/, '')}</small><small>{t}</small></span>
      {extra}
    </div>
  );
}


/** グラフの下の表：金額・点数・構成比・累積構成比 */
function ShareTable({ keys, label, src, sel, ox, mi, unit, onPick }: {
  keys: number[]; label: (k: number) => string; src: Cell[]; sel: Set<number>; ox?: (k: number) => boolean; mi: number; unit: 'k' | 'y'; onPick: (k: number) => void;
}) {
  // 構成比・累積：metrics.ts の share・cumShare（マイナスを含めば出さない。金額・点数は出す）
  const vals = keys.map((k) => src[k]?.[mi] || 0);
  if (vals.every((x) => x === 0)) return null;
  return (
    <details className="ctd">
      <summary>表で見る（構成比・累積構成比）</summary>
      <table className="ctb">
        <thead><tr><th /><th>金額</th><th>点数</th><th>構成比</th><th>累積</th></tr></thead>
        <tbody>
          {keys.map((k, n) => {
            const x = src[k], cu = cumShare(vals, n);
            const z = !x[0] && !x[1];
            return (
              <tr key={k} className={(sel.has(k) ? 'on' : '') + (ox?.(k) ? ' ox' : '') + (z ? ' zr' : '')} {...(z ? {} : tapRow(() => onPick(k)))}>
                <th>{label(k)}</th><td>{money(x[1], unit)}</td><td>{fmtQty(x[0])}</td><td>{dash(share(x[mi], vals), () => pct(share(x[mi], vals), { digits: 1 }))}</td>
                <td className="cu">{cu.v != null ? <><span style={{ width: `${(cu.v * 100).toFixed(1)}%` }} />{pct(cu, { digits: 1 })}</> : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
